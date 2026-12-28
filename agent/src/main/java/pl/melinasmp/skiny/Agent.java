package pl.melinasmp.skiny;

import java.io.File;
import java.lang.instrument.ClassFileTransformer;
import java.lang.instrument.Instrumentation;
import java.util.jar.JarFile;

/**
 * Skiny graczy wbudowane w launcher, bez moda. Launcher dodaje przy starcie gry -javaagent:skiny.jar=adres/skinów/,
 * a łatka zmienia bibliotekę authlib, z której Minecraft bierze skiny. Działa na czystym Minecrafcie i z każdym
 * silnikiem modów, od wersji 1.20.3.
 */
public final class Agent {
    private Agent() {}

    public static void premain(String root, Instrumentation inst) {
        try {
            if (root == null || root.isBlank()) return;
            File jar = new File(Agent.class.getProtectionDomain().getCodeSource().getLocation().toURI());
            // silniki modów mają osobne ładowarki klas – wspólna jest tylko ta najniższa (null)
            inst.appendToBootstrapClassLoaderSearch(new JarFile(jar));
            Class.forName("pl.melinasmp.skiny.Skins", true, null).getMethod("init", String.class, File.class)
                    .invoke(null, root, new File(jar.getParentFile(), "skiny-ostatnie.properties"));
            inst.addTransformer((ClassFileTransformer) Class.forName("pl.melinasmp.skiny.Patch", true, null).getConstructor().newInstance());
        } catch (Throwable e) {
            System.err.println("[Skiny] Latka wylaczona: " + e);
        }
    }
}
