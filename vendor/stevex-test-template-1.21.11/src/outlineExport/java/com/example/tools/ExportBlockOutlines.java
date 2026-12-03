package com.example.tools;

import com.google.gson.Gson;
import net.minecraft.SharedConstants;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.server.Bootstrap;
import net.minecraft.world.level.BlockGetter;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.phys.shapes.CollisionContext;

import java.lang.reflect.Proxy;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public final class ExportBlockOutlines {
    private static final class ContextRequired extends RuntimeException {}

    private static <T> T denyContext(Class<T> type) {
        return type.cast(Proxy.newProxyInstance(type.getClassLoader(), new Class<?>[]{type},
            (proxy, method, args) -> { throw new ContextRequired(); }));
    }

    public static void main(String[] args) throws Exception {
        SharedConstants.tryDetectVersion();
        Bootstrap.bootStrap();
        var world = denyContext(BlockGetter.class);
        var entity = denyContext(CollisionContext.class);
        var stateShapes = new int[Block.BLOCK_STATE_REGISTRY.size()];
        Arrays.fill(stateShapes, -1);
        var names = new LinkedHashMap<String, List<Integer>>();
        var shapes = new LinkedHashMap<List<List<Double>>, Integer>();
        shapes.put(List.of(), 0);
        int skipped = 0;
        for (BlockState state : Block.BLOCK_STATE_REGISTRY) {
            int id = Block.getId(state);
            String name = BuiltInRegistries.BLOCK.getKey(state.getBlock()).getPath();
            var range = names.computeIfAbsent(name, ignored -> new ArrayList<>(List.of(id, id)));
            range.set(1, id);
            if (state.hasOffsetFunction()) {
                skipped++;
                continue;
            }
            try {
                var boxes = state.getShape(world, BlockPos.ZERO, entity).toAabbs().stream()
                    .map(b -> List.of(b.minX, b.minY, b.minZ, b.maxX, b.maxY, b.maxZ)).toList();
                stateShapes[id] = shapes.computeIfAbsent(boxes, ignored -> shapes.size());
            } catch (ContextRequired needsLiveWorld) {
                skipped++;
            }
        }
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("format", 1);
        data.put("minecraftVersion", SharedConstants.getCurrentVersion().name());
        data.put("source", "vanilla BlockState.getShape().toAabbs()");
        data.put("blockRanges", names);
        data.put("stateShapes", stateShapes);
        data.put("shapes", shapes.keySet());
        Path target = Path.of(args[0]);
        Files.createDirectories(target.getParent());
        Files.writeString(target, new Gson().toJson(data) + "\n");
        System.out.printf("Exported %d state outlines; %d unknown; %d unique shapes%n",
            stateShapes.length - skipped, skipped, shapes.size());
    }
}
