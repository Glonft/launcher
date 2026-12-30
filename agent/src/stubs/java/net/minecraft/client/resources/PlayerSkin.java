package net.minecraft.client.resources;

import net.minecraft.resources.ResourceLocation;

public record PlayerSkin(ResourceLocation texture, String textureUrl, ResourceLocation capeTexture, ResourceLocation elytraTexture, Model model, boolean secure) {
    public enum Model {}
}
