package net.minecraft.resources;

public final class ResourceLocation {
    public static native ResourceLocation fromNamespaceAndPath(String namespace, String path);
    public static native ResourceLocation withDefaultNamespace(String path);
}
