package net.minecraft.world.entity;

public abstract class Entity {
    public native String getScoreboardName();
    public native boolean isInvisible();
    public native boolean onGround();
    public native boolean isInWater();
    public native int getId();
}
