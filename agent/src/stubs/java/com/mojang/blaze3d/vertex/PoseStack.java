package com.mojang.blaze3d.vertex;

public class PoseStack {
    public native void pushPose();
    public native void popPose();
    public native void translate(float x, float y, float z);
    public native void scale(float x, float y, float z);
    public native void mulPose(org.joml.Quaternionf q);
    public native Pose last();

    public static final class Pose {}
}
