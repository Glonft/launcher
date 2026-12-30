package com.mojang.blaze3d.platform;

public class NativeImage {
    public static native NativeImage read(java.io.InputStream in) throws java.io.IOException;
    public native int getWidth();
    public native int getHeight();
    public native int getPixelRGBA(int x, int y);
}
