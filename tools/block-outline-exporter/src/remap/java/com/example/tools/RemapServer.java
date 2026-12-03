package com.example.tools;

import net.fabricmc.mappingio.adapter.MappingSourceNsSwitch;
import net.fabricmc.mappingio.format.proguard.ProGuardFileReader;
import net.fabricmc.mappingio.tree.MappingTree;
import net.fabricmc.mappingio.tree.MemoryMappingTree;
import net.fabricmc.tinyremapper.IMappingProvider;
import net.fabricmc.tinyremapper.NonClassCopyMode;
import net.fabricmc.tinyremapper.OutputConsumerPath;
import net.fabricmc.tinyremapper.TinyRemapper;

import java.io.Reader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.stream.Stream;

/** Remaps an obfuscated vanilla server jar to Mojang names. Args: input.jar mappings.txt output.jar librariesDir */
public final class RemapServer {
    public static void main(String[] args) throws Exception {
        Path input = Path.of(args[0]), mappings = Path.of(args[1]), output = Path.of(args[2]), libraries = Path.of(args[3]);
        var tree = new MemoryMappingTree();
        // ProGuard lines read named -> obfuscated; switch so obfuscated names are the source namespace.
        try (Reader reader = Files.newBufferedReader(mappings)) {
            ProGuardFileReader.read(reader, "named", "official", new MappingSourceNsSwitch(tree, "official"));
        }
        int named = tree.getNamespaceId("named");
        IMappingProvider provider = out -> {
            for (MappingTree.ClassMapping c : tree.getClasses()) {
                String owner = c.getSrcName();
                out.acceptClass(owner, c.getName(named));
                for (var m : c.getMethods()) out.acceptMethod(new IMappingProvider.Member(owner, m.getSrcName(), m.getSrcDesc()), m.getName(named));
                for (var f : c.getFields()) out.acceptField(new IMappingProvider.Member(owner, f.getSrcName(), f.getSrcDesc()), f.getName(named));
            }
        };
        TinyRemapper remapper = TinyRemapper.newRemapper().withMappings(provider).rebuildSourceFilenames(false).build();
        Files.deleteIfExists(output);
        Files.createDirectories(output.getParent());
        try (var consumer = new OutputConsumerPath.Builder(output).build(); Stream<Path> libs = Files.walk(libraries)) {
            consumer.addNonClassFiles(input, NonClassCopyMode.FIX_META_INF, remapper);
            remapper.readInputs(input);
            remapper.readClassPath(libs.filter(p -> p.toString().endsWith(".jar")).toArray(Path[]::new));
            remapper.apply(consumer);
        } finally {
            remapper.finish();
        }
        System.out.printf("Remapped %s -> %s (%d classes mapped)%n", input.getFileName(), output, tree.getClasses().size());
    }
}
