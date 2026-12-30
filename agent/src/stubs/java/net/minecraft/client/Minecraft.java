package net.minecraft.client;

public class Minecraft {
    public static native Minecraft getInstance();
    public native net.minecraft.client.renderer.texture.TextureManager getTextureManager();
    public native User getUser();
}
