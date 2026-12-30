package net.minecraft.client.model.geom;

public final class ModelPart {
    public boolean visible;
    public native void translateAndRotate(com.mojang.blaze3d.vertex.PoseStack pose);
    public native PartPose getInitialPose();
}
