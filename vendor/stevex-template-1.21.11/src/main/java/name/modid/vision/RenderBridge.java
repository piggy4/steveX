package name.modid.vision;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.channels.Channels;
import java.util.Map;
import java.util.LinkedHashMap;
import java.util.UUID;
import java.util.Base64;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import net.minecraft.client.Camera;
import net.minecraft.client.CameraType;
import net.minecraft.client.Minecraft;
import net.minecraft.client.Screenshot;
import net.minecraft.util.Util;
import net.minecraft.client.gui.screens.PauseScreen;
import net.minecraft.world.entity.Entity;
import name.modid.AgentWebSocketServer;
import name.modid.AgentWebSocketServer.WsHandler;
import name.modid.mixin.NativeImagePngInvoker;

/** One operator-controlled spectator camera, with isolated per-agent memory contexts. */
public final class RenderBridge {
    private static final Semaphore CAMERA_ALIGNED = new Semaphore(0);
    // Switching the spectated player resets the client camera; wait for this many matching
    // world frames so a half-updated view (e.g. empty sky) is never captured.
    private static final int REQUIRED_MATCHING_FRAMES = 20;
    private static final AtomicReference<CompletableFuture<Map<String, Object>>> PENDING_RGB = new AtomicReference<>();
    private static volatile UUID target;
    private static String agentId;
    private static String memoryNamespace;
    private static int matchingFrames;
    private static net.minecraft.client.multiplayer.ClientLevel boundLevel;
    private static boolean previousHideGui;
    private static boolean previousPause;
    private static CameraType previousCameraType;
    private static CameraType selectedCameraType = CameraType.FIRST_PERSON;
    private static String perspective = "first-person";

    private RenderBridge() {}

    public static boolean isBound() { return target != null; }

    private static Map<String, Object> feedbackStatus() {
        java.nio.file.Path root = MemoryPaths.directory();
        return Map.of("cellsFilePresent", java.nio.file.Files.isRegularFile(root.resolve("memory_cells.bin")),
                "spritesFilePresent", java.nio.file.Files.isRegularFile(root.resolve("memory_sprites.bin")),
                "note", "Files are optional evidence inputs, not a guarantee of valid deletion evidence");
    }

    public static void register(Map<String, WsHandler> handlers) {
        handlers.put("render/bind", RenderBridge::bind);
        handlers.put("render/status", params -> status());
        handlers.put("render/capture", RenderBridge::capture);
        handlers.put("render/unbind", params -> unbind());
    }

    public static void onFrame(Camera camera) {
        RenderDemand.INSTANCE.onWorldFrame();
        if (target == null) return;
        if (camera.entity() != null && target.equals(camera.entity().getUUID())
                && camera.isDetached() == (selectedCameraType != CameraType.FIRST_PERSON)) {
            if (matchingFrames < REQUIRED_MATCHING_FRAMES && ++matchingFrames == REQUIRED_MATCHING_FRAMES) {
                CAMERA_ALIGNED.drainPermits();
                CAMERA_ALIGNED.release();
            }
            var pending = PENDING_RGB.get();
            Minecraft mc = Minecraft.getInstance();
            if (pending != null && mc.player != null && mc.player.isSpectator() && mc.screen == null
                    && mc.options.getCameraType() == selectedCameraType && mc.level != null
                    && mc.level.hasChunkAt(camera.blockPosition()) && PENDING_RGB.compareAndSet(pending, null)) {
                readRgb(camera, pending);
            }
        } else {
            matchingFrames = 0;
        }
    }

    private static void readRgb(Camera camera, CompletableFuture<Map<String, Object>> pending) {
        try {
            Minecraft mc = Minecraft.getInstance();
            var pos = camera.position();
            var metadata = Map.<String, Object>of(
                    "cameraUuid", camera.entity().getUUID().toString(),
                    "dimension", mc.level.dimension().identifier().toString(),
                    "timestamp", System.currentTimeMillis(),
                    "camera", Map.of("position", List.of(pos.x, pos.y, pos.z),
                            "yawDegrees", camera.yRot(), "pitchDegrees", camera.xRot()));
            Screenshot.takeScreenshot(mc.getMainRenderTarget(), image -> Util.ioPool().execute(() -> {
                try (image) {
                    var bytes = new ByteArrayOutputStream();
                    if (!((NativeImagePngInvoker) (Object) image).stevex$writePng(Channels.newChannel(bytes))) {
                        throw new IOException("Native PNG encoder failed");
                    }
                    Map<String, Object> frame = new LinkedHashMap<>(metadata);
                    frame.put("ok", true);
                    frame.put("rgbOnly", true);
                    frame.put("width", image.getWidth());
                    frame.put("height", image.getHeight());
                    frame.put("rgb", Map.of("mimeType", "image/png",
                            "base64", Base64.getEncoder().encodeToString(bytes.toByteArray())));
                    pending.complete(frame);
                } catch (Exception error) {
                    pending.completeExceptionally(error);
                }
            }));
        } catch (Exception error) {
            pending.completeExceptionally(error);
        }
    }

    private static Map<String, Object> captureRgb() {
        var pending = new CompletableFuture<Map<String, Object>>();
        PENDING_RGB.set(pending);
        try {
            return pending.get(5, TimeUnit.SECONDS);
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            return Map.of("ok", false, "error", "RGB capture interrupted");
        } catch (java.util.concurrent.TimeoutException error) {
            return Map.of("ok", false, "error", "RGB capture timed out");
        } catch (java.util.concurrent.ExecutionException error) {
            return Map.of("ok", false, "error", "RGB capture failed: " + error.getCause());
        } finally {
            PENDING_RGB.compareAndSet(pending, null);
        }
    }

    private static Map<String, Object> bind(Map<String, Object> params) {
        String requestedPerspective = String.valueOf(params.getOrDefault("perspective", "first-person"));
        CameraType requestedType = switch (requestedPerspective) {
            case "first-person" -> CameraType.FIRST_PERSON;
            case "third-person-back" -> CameraType.THIRD_PERSON_BACK;
            case "third-person-front" -> CameraType.THIRD_PERSON_FRONT;
            default -> null;
        };
        if (requestedType == null) return Map.of("ok", false, "error", "invalid perspective");
        UUID uuid = UUID.fromString(String.valueOf(params.get("targetUuid")));
        String name = MemoryPaths.identifier((String) params.get("agentId"));
        String namespace = MemoryPaths.identifier((String) params.get("memoryNamespace"));
        synchronized (VisionApi.CAPTURE_LOCK) {
            Map<String, Object> result = AgentWebSocketServer.runOnClient(3000, "render bind", ref -> {
                Minecraft mc = Minecraft.getInstance();
                if (mc.player == null || mc.level == null) {
                    ref.value = Map.of("ok", false, "error", "renderer must join the same server as the Mineflayer player");
                    return;
                }
                if (!mc.player.isSpectator()) {
                    ref.value = Map.of("ok", false, "error", "renderer must be an operator in spectator mode; run /gamemode spectator for its account");
                    return;
                }
                if (uuid.equals(mc.player.getUUID())) {
                    ref.value = Map.of("ok", false, "error", "target must be a separate Mineflayer player");
                    return;
                }
                if (mc.screen != null && !(mc.screen instanceof PauseScreen)) {
                    ref.value = Map.of("ok", false, "error", "close renderer menus before switching agents");
                    return;
                }
                Entity camera = mc.getCameraEntity();
                if (uuid.equals(target) && name.equals(agentId) && namespace.equals(memoryNamespace)
                        && requestedType == selectedCameraType && mc.options.getCameraType() == requestedType
                        && boundLevel == mc.level && camera != null && uuid.equals(camera.getUUID())) {
                    if (RenderDemand.INSTANCE.enabled() && mc.screen instanceof PauseScreen) mc.screen.onClose();
                    ref.value = Map.of("ok", true, "binding", true, "reused", true,
                            "targetUuid", uuid.toString(), "agentId", name);
                    return;
                }
                try {
                    MemoryPaths.select(namespace, name, uuid, mc.getCurrentServer() == null ? "singleplayer" : mc.getCurrentServer().ip);
                } catch (java.io.IOException error) {
                    ref.value = Map.of("ok", false, "error", error.getMessage());
                    return;
                }
                ContainerMemoryTracker.onMemorySwitch();
                if (target == null) {
                    previousHideGui = mc.options.hideGui;
                    previousPause = mc.options.pauseOnLostFocus;
                    previousCameraType = mc.options.getCameraType();
                }
                target = uuid;
                boundLevel = mc.level;
                agentId = name;
                memoryNamespace = namespace;
                matchingFrames = 0;
                CAMERA_ALIGNED.drainPermits();
                mc.options.hideGui = true;
                mc.options.pauseOnLostFocus = false;
                perspective = requestedPerspective;
                selectedCameraType = requestedType;
                mc.options.setCameraType(selectedCameraType);
                if (RenderDemand.INSTANCE.enabled() && mc.screen instanceof PauseScreen) mc.screen.onClose();
                mc.player.connection.sendCommand("spectate " + uuid);
                ref.value = Map.of("ok", true, "binding", true, "targetUuid", uuid.toString(), "agentId", name);
            });
            if (result == null) return Map.of("ok", false, "error", "render bind timed out");
            return result;
        }
    }

    private static Map<String, Object> status() {
        Map<String, Object> result = AgentWebSocketServer.runOnClient(3000, "render status", ref -> {
            Minecraft mc = Minecraft.getInstance();
            Entity camera = mc.getCameraEntity();
            boolean ready = target != null && mc.player != null && mc.level != null
                    && mc.player.isSpectator() && camera != null && target.equals(camera.getUUID())
                    && mc.options.getCameraType() == selectedCameraType && mc.screen == null
                    && mc.level.hasChunkAt(camera.blockPosition()) && matchingFrames >= REQUIRED_MATCHING_FRAMES;
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("ok", true);
            data.put("ready", ready);
            data.put("perspective", perspective);
            data.put("dimension", mc.level == null ? "unknown" : mc.level.dimension().identifier().toString());
            data.put("targetUuid", target == null ? null : target.toString());
            data.put("agentId", agentId);
            data.put("memoryNamespace", memoryNamespace);
            data.put("memoryDirectory", target == null ? null : MemoryPaths.directory().toString());
            data.put("cameraUuid", camera == null ? null : camera.getUUID().toString());
            if (camera != null) {
                var cp = camera.position();
                data.put("cameraPosition", List.of(cp.x, cp.y, cp.z));
            }
            data.put("targetLoaded", target != null && mc.level != null && mc.level.getPlayerByUUID(target) != null);
            data.put("matchingFrames", matchingFrames);
            data.put("spectator", mc.player != null && mc.player.isSpectator());
            data.put("screenOpen", mc.screen != null);
            data.put("screenType", mc.screen == null ? null : mc.screen.getClass().getSimpleName());
            data.put("rendering", RenderDemand.INSTANCE.status());
            long window = mc.getWindow().handle();
            data.put("windowVisible", org.lwjgl.glfw.GLFW.glfwGetWindowAttrib(window, org.lwjgl.glfw.GLFW.GLFW_VISIBLE) != 0);
            data.put("windowFocused", org.lwjgl.glfw.GLFW.glfwGetWindowAttrib(window, org.lwjgl.glfw.GLFW.GLFW_FOCUSED) != 0);
            data.put("mouseGrabbed", mc.mouseHandler.isMouseGrabbed());
            if (target != null) data.put("memoryFeedback", feedbackStatus());
            ref.value = data;
        });
        return result == null ? Map.of("ok", false, "error", "render status timed out") : result;
    }

    private static Map<String, Object> capture(Map<String, Object> params) {
        synchronized (VisionApi.CAPTURE_LOCK) {
            if (target == null || !target.toString().equals(params.get("targetUuid"))
                    || !agentId.equals(params.get("agentId")) || !memoryNamespace.equals(params.get("memoryNamespace"))
                    || !perspective.equals(params.getOrDefault("perspective", "first-person"))) {
                return Map.of("ok", false, "error", "capture identity differs from the selected camera/memory context");
            }
            try (var demand = RenderDemand.INSTANCE.acquire()) {
                long readinessStart = System.nanoTime();
                long deadline = System.nanoTime() + java.util.concurrent.TimeUnit.SECONDS.toNanos(15);
                long nextRepair = System.nanoTime() + java.util.concurrent.TimeUnit.MILLISECONDS.toNanos(500);
                Map<String, Object> state = status();
                while (!Boolean.TRUE.equals(state.get("ready"))) {
                    if (Boolean.TRUE.equals(state.get("screenOpen")) || !Boolean.TRUE.equals(state.get("spectator"))
                            || state.get("targetUuid") == null || !Boolean.TRUE.equals(state.get("ok"))
                            || System.nanoTime() >= deadline) {
                        return Map.of("ok", false, "error", "camera not ready: check menus, spectator/operator permissions and target loading", "state", state);
                    }
                    // A far-away player's camera packet can arrive before its spawn packet.
                    if (Boolean.TRUE.equals(state.get("targetLoaded")) && !target.toString().equals(state.get("cameraUuid"))
                            && System.nanoTime() >= nextRepair) {
                        AgentWebSocketServer.runOnClient(3000, "repair spectator camera", ref -> {
                            Minecraft mc = Minecraft.getInstance();
                            if (mc.player != null && mc.player.isSpectator()) {
                                mc.player.connection.sendCommand("spectate");
                                mc.player.connection.sendCommand("spectate " + target);
                            }
                            ref.value = Map.of("ok", true);
                        });
                        nextRepair = System.nanoTime() + java.util.concurrent.TimeUnit.MILLISECONDS.toNanos(500);
                    }
                    try { CAMERA_ALIGNED.tryAcquire(100, TimeUnit.MILLISECONDS); }
                    catch (InterruptedException error) {
                        Thread.currentThread().interrupt();
                        return Map.of("ok", false, "error", "render warmup interrupted");
                    }
                    state = status();
                }
                boolean previewOnly = selectedCameraType != CameraType.FIRST_PERSON;
                long captureStart = System.nanoTime();
                boolean rgbOnly = Boolean.TRUE.equals(params.get("rgbOnly"));
                Map<String, Object> frame = rgbOnly ? captureRgb() : VisionApi.capture(true, previewOnly);
                if (!Boolean.TRUE.equals(frame.get("ok"))) return frame;
                if (!target.toString().equals(frame.get("cameraUuid"))) {
                    return Map.of("ok", false, "error", "camera changed during capture; discard frame");
                }
                frame.put("frameId", UUID.randomUUID().toString());
                frame.put("perspective", perspective);
                frame.put("previewOnly", previewOnly);
                if (!rgbOnly) frame.put("dimension", state.get("dimension"));
                frame.put("agentId", agentId);
                frame.put("memoryNamespace", memoryNamespace);
                if (!rgbOnly) frame.put("memoryDirectory", MemoryPaths.directory().toString());
                frame.put("targetUuid", target.toString());
                if (!rgbOnly) frame.put("memoryFeedback", feedbackStatus());
                frame.put("includeHud", false);
                frame.put("renderTiming", Map.of("cameraReadyMs", (captureStart - readinessStart) / 1e6,
                        "fabricCaptureMs", (System.nanoTime() - captureStart) / 1e6));
                frame.put("synchronization", "server-spectator-camera; client-interpolated; not server-tick-locked");
                return frame;
            }
        }
    }

    private static Map<String, Object> unbind() {
        synchronized (VisionApi.CAPTURE_LOCK) {
            Map<String, Object> result = AgentWebSocketServer.runOnClient(3000, "render unbind", ref -> {
                Minecraft mc = Minecraft.getInstance();
                if (target != null) {
                    if (mc.player != null) mc.player.connection.sendCommand("spectate");
                    mc.options.hideGui = previousHideGui;
                    mc.options.pauseOnLostFocus = previousPause;
                    mc.options.setCameraType(previousCameraType);
                }
                target = null;
                boundLevel = null;
                agentId = null;
                memoryNamespace = null;
                ContainerMemoryTracker.onMemorySwitch();
                MemoryPaths.clearSelection();
                matchingFrames = 0;
                CAMERA_ALIGNED.drainPermits();
                ref.value = Map.of("ok", true);
            });
            return result == null ? Map.of("ok", false, "error", "render unbind timed out") : result;
        }
    }
}
