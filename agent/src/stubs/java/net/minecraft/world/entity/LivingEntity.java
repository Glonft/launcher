package net.minecraft.world.entity;

public abstract class LivingEntity extends Entity {
    public native net.minecraft.world.item.ItemStack getItemBySlot(EquipmentSlot slot);
}
