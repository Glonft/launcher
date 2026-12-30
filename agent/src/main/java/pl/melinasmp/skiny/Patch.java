package pl.melinasmp.skiny;

import org.objectweb.asm.ClassReader;
import org.objectweb.asm.ClassVisitor;
import org.objectweb.asm.ClassWriter;
import org.objectweb.asm.Label;
import org.objectweb.asm.MethodVisitor;
import org.objectweb.asm.Opcodes;
import org.objectweb.asm.Type;

import java.lang.instrument.ClassFileTransformer;
import java.security.ProtectionDomain;

/**
 * Zmienia klasy authlib tak, żeby pytały o skiny {@link Skins}. Nazwy klas zmieniają się między wersjami gry,
 * więc metody rozpoznajemy po nazwie i typach, a nie po klasie. Gdy coś się nie zgadza, gra działa dalej bez łatki.
 */
public final class Patch implements ClassFileTransformer {
    private static final String AUTHLIB = "com/mojang/authlib/";
    private static final String PROPERTY = "Lcom/mojang/authlib/properties/Property;";
    private static final String HOOK = "pl/melinasmp/skiny/Skins";
    private static final String PLAYER = "net/minecraft/client/renderer/entity/player/PlayerRenderer";
    private static final String CLIENT_PLAYER = "net/minecraft/client/player/AbstractClientPlayer";
    private static final String SKIN = "net/minecraft/client/resources/PlayerSkin";

    @Override
    public byte[] transform(ClassLoader loader, String name, Class<?> old, ProtectionDomain domain, byte[] code) {
        boolean player = PLAYER.equals(name) && Kosmetyki.enabled(), skin = CLIENT_PLAYER.equals(name) && Kosmetyki.enabled();
        if (name == null || !player && !skin && !name.startsWith(AUTHLIB)) return null;
        try {
            return player ? patchPlayer(code) : skin ? patchSkin(code) : patch(code);
        } catch (Throwable e) {
            System.err.println("[Skiny] Nie udalo sie zmienic " + name + ": " + e);
            return null;
        }
    }

    /** Zwraca zmienioną klasę albo null, gdy nie ma w niej nic do zmiany. */
    static byte[] patch(byte[] code) {
        ClassReader in = new ClassReader(code);
        ClassWriter out = new ClassWriter(in, ClassWriter.COMPUTE_MAXS);
        boolean[] changed = {false};
        in.accept(new ClassVisitor(Opcodes.ASM9, out) {
            @Override
            public MethodVisitor visitMethod(int access, String name, String desc, String signature, String[] exceptions) {
                MethodVisitor mv = super.visitMethod(access, name, desc, signature, exceptions);
                if ((access & Opcodes.ACC_ABSTRACT) != 0) return mv;
                int arg = (access & Opcodes.ACC_STATIC) != 0 ? 0 : 1;
                MethodVisitor hook = switch (name) {
                    case "getPackedTextures" -> desc.endsWith(")" + PROPERTY) ? onReturn(mv, arg) : null;
                    case "unpackTextures" -> desc.startsWith("(" + PROPERTY + ")") ? onEnter(mv, arg) : null;
                    case "getPropertySignatureState" -> desc.startsWith("(" + PROPERTY + ")") ? shortcut(mv, arg, Type.getReturnType(desc)) : null;
                    case "isAllowedTextureDomain" -> desc.equals("(Ljava/lang/String;)Z") ? shortcut(mv, arg, Type.BOOLEAN_TYPE) : null;
                    default -> null;
                };
                if (hook != null) changed[0] = true;
                return hook != null ? hook : mv;
            }
        }, 0);
        return changed[0] ? out.toByteArray() : null;
    }

    /** Na końcu konstruktora PlayerRenderer: Kosmetyki.attach(this, MethodHandles.lookup()). */
    static byte[] patchPlayer(byte[] code) {
        ClassReader in = new ClassReader(code);
        ClassWriter out = new ClassWriter(in, ClassWriter.COMPUTE_MAXS);
        in.accept(new ClassVisitor(Opcodes.ASM9, out) {
            @Override
            public MethodVisitor visitMethod(int access, String name, String desc, String signature, String[] exceptions) {
                MethodVisitor mv = super.visitMethod(access, name, desc, signature, exceptions);
                return !name.equals("<init>") ? mv : new MethodVisitor(Opcodes.ASM9, mv) {
                    @Override
                    public void visitInsn(int op) {
                        if (op == Opcodes.RETURN) {
                            super.visitVarInsn(Opcodes.ALOAD, 0);
                            super.visitMethodInsn(Opcodes.INVOKESTATIC, "java/lang/invoke/MethodHandles", "lookup", "()Ljava/lang/invoke/MethodHandles$Lookup;", false);
                            super.visitMethodInsn(Opcodes.INVOKESTATIC, "pl/melinasmp/skiny/Kosmetyki", "attach", "(Ljava/lang/Object;Ljava/lang/invoke/MethodHandles$Lookup;)V", false);
                        }
                        super.visitInsn(op);
                    }
                };
            }
        }, 0);
        return out.toByteArray();
    }

    /** AbstractClientPlayer.getSkin(): return x → return Kosmetyki.skin(this, x). */
    static byte[] patchSkin(byte[] code) {
        ClassReader in = new ClassReader(code);
        ClassWriter out = new ClassWriter(in, ClassWriter.COMPUTE_MAXS);
        in.accept(new ClassVisitor(Opcodes.ASM9, out) {
            @Override
            public MethodVisitor visitMethod(int access, String name, String desc, String signature, String[] exceptions) {
                MethodVisitor mv = super.visitMethod(access, name, desc, signature, exceptions);
                return !name.equals("getSkin") || !desc.equals("()L" + SKIN + ";") ? mv : new MethodVisitor(Opcodes.ASM9, mv) {
                    @Override
                    public void visitInsn(int op) {
                        if (op == Opcodes.ARETURN) {
                            super.visitVarInsn(Opcodes.ALOAD, 0);
                            super.visitInsn(Opcodes.SWAP);
                            super.visitMethodInsn(Opcodes.INVOKESTATIC, "pl/melinasmp/skiny/Kosmetyki", "skin", "(Ljava/lang/Object;Ljava/lang/Object;)Ljava/lang/Object;", false);
                            super.visitTypeInsn(Opcodes.CHECKCAST, SKIN);
                        }
                        super.visitInsn(op);
                    }
                };
            }
        }, 0);
        return out.toByteArray();
    }

    /** arg = Skins.resolve(arg) na początku metody. */
    private static MethodVisitor onEnter(MethodVisitor mv, int arg) {
        return new MethodVisitor(Opcodes.ASM9, mv) {
            @Override
            public void visitCode() {
                super.visitCode();
                super.visitVarInsn(Opcodes.ALOAD, arg);
                super.visitMethodInsn(Opcodes.INVOKESTATIC, HOOK, "resolve", "(Ljava/lang/Object;)Ljava/lang/Object;", false);
                super.visitTypeInsn(Opcodes.CHECKCAST, Type.getType(PROPERTY).getInternalName());
                super.visitVarInsn(Opcodes.ASTORE, arg);
            }
        };
    }

    /** return x → return Skins.pack(arg, x). */
    private static MethodVisitor onReturn(MethodVisitor mv, int arg) {
        return new MethodVisitor(Opcodes.ASM9, mv) {
            @Override
            public void visitInsn(int op) {
                if (op == Opcodes.ARETURN) {
                    super.visitVarInsn(Opcodes.ALOAD, arg);
                    super.visitInsn(Opcodes.SWAP);
                    super.visitMethodInsn(Opcodes.INVOKESTATIC, HOOK, "pack", "(Ljava/lang/Object;Ljava/lang/Object;)Ljava/lang/Object;", false);
                    super.visitTypeInsn(Opcodes.CHECKCAST, Type.getType(PROPERTY).getInternalName());
                }
                super.visitInsn(op);
            }
        };
    }

    /** Na początku metody: if (Skins.ours(arg)) return true (albo SIGNED). Dzięki temu skiny z panelu nie zależą od serwerów Mojang. */
    private static MethodVisitor shortcut(MethodVisitor mv, int arg, Type type) {
        return new MethodVisitor(Opcodes.ASM9, mv) {
            @Override
            public void visitCode() {
                super.visitCode();
                Label rest = new Label();
                super.visitVarInsn(Opcodes.ALOAD, arg);
                super.visitMethodInsn(Opcodes.INVOKESTATIC, HOOK, "ours", "(Ljava/lang/Object;)Z", false);
                super.visitJumpInsn(Opcodes.IFEQ, rest);
                if (type == Type.BOOLEAN_TYPE) {
                    super.visitInsn(Opcodes.ICONST_1);
                    super.visitInsn(Opcodes.IRETURN);
                } else {
                    super.visitFieldInsn(Opcodes.GETSTATIC, type.getInternalName(), "SIGNED", type.getDescriptor());
                    super.visitInsn(Opcodes.ARETURN);
                }
                super.visitLabel(rest);
                super.visitFrame(Opcodes.F_SAME, 0, null, 0, null);
            }
        };
    }
}
