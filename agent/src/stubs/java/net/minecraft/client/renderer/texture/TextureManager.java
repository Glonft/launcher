package net.minecraft.client.renderer.texture;

public class TextureManager {
    public native void register(net.minecraft.resources.ResourceLocation id, AbstractTexture texture);
    public native void release(net.minecraft.resources.ResourceLocation id);
}
