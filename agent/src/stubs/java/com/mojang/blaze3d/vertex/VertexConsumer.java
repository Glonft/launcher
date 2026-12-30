package com.mojang.blaze3d.vertex;

public interface VertexConsumer {
    default VertexConsumer addVertex(PoseStack.Pose p, float x, float y, float z) { return this; }
    VertexConsumer setColor(int argb);
    default VertexConsumer setColor(int r, int g, int b, int a) { return this; }
    VertexConsumer setUv(float u, float v);
    default VertexConsumer setOverlay(int overlay) { return this; }
    default VertexConsumer setLight(int light) { return this; }
    default VertexConsumer setNormal(PoseStack.Pose p, float x, float y, float z) { return this; }
}
