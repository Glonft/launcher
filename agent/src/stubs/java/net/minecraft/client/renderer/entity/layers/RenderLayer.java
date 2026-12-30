package net.minecraft.client.renderer.entity.layers;

public abstract class RenderLayer {
    public RenderLayer(net.minecraft.client.renderer.entity.RenderLayerParent parent) {}
    public native net.minecraft.client.model.EntityModel getParentModel();
    public abstract void render(com.mojang.blaze3d.vertex.PoseStack pose, net.minecraft.client.renderer.MultiBufferSource buffers, int light,
                                net.minecraft.world.entity.Entity entity, float a, float b, float c, float d, float e, float f);
}
