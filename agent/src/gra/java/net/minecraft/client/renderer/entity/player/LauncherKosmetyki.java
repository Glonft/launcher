package net.minecraft.client.renderer.entity.player;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.mojang.blaze3d.platform.NativeImage;
import com.mojang.blaze3d.vertex.PoseStack;
import com.mojang.blaze3d.vertex.VertexConsumer;
import net.minecraft.client.Minecraft;
import net.minecraft.client.model.HumanoidModel;
import net.minecraft.client.model.geom.ModelPart;
import net.minecraft.client.renderer.MultiBufferSource;
import net.minecraft.client.renderer.RenderType;
import net.minecraft.client.renderer.entity.LivingEntityRenderer;
import net.minecraft.client.renderer.entity.RenderLayerParent;
import net.minecraft.client.renderer.entity.layers.RenderLayer;
import net.minecraft.client.renderer.texture.DynamicTexture;
import net.minecraft.client.resources.PlayerSkin;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.EquipmentSlot;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.item.Items;
import org.joml.Quaternionf;
import pl.melinasmp.skiny.Kosmetyki;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.HashMap;
import java.util.Map;
import java.util.function.BinaryOperator;

/**
 * Warstwa z kosmetykami na modelu gracza. Klasę tworzy w grze {@link Kosmetyki#attach}, dlatego jest jedna, bez klas
 * wewnętrznych i lambd. Model przygotowuje panel (app/lib/bbmodel.js) w układzie Blockbencha: 1 = piksel, y w górę.
 * Zwykłej peleryny nie rysujemy sami: podajemy grze jej teksturę ({@link #apply}), więc jest dokładnie taka jak w Minecrafcie.
 */
@SuppressWarnings({"rawtypes", "unchecked"})
public final class LauncherKosmetyki extends RenderLayer implements BinaryOperator<Object> {
    /** Liczb na wierzchołek (x, y, z, u, v), ściankę (tekstura, wektor, 4 wierzchołki) i kość w klatce (obrót, przesunięcie, skala). */
    private static final int VERTEX = 5, QUAD = 4 + 4 * VERTEX, FRAME = 9;
    private static final int IDLE = 0, RUN = 1, FLY = 2;
    private static final String[] ANIMS = {"idle", "run", "fly"};
    private static final Map<String, LauncherKosmetyki> MODELS = new HashMap<>();
    /** Gracz → [bieg, lot, czas]: płynne przejścia między animacjami. */
    private static final Map<Integer, float[]> MOVES = new HashMap<>();

    // ten sam obiekt służy też za wczytany model (osobna klasa wymagałaby osobnego tworzenia w grze)
    private boolean broken, hideElytra, hideHelmet;
    /** cape = kategoria peleryn, vanilla = tekstura zwykłej peleryny, wings = ma na niej też elytrę. */
    private boolean cape, wings;
    private ResourceLocation vanilla;
    private ResourceLocation[] textures;
    private int[] parents;
    private String[] parts;
    private float[][] rest, quads; // rest: oś (3) i obrót (3)
    private final float[] lengths = new float[3];
    private final int[] frames = new int[3];
    private final float[][][] anims = new float[3][][];

    public LauncherKosmetyki(RenderLayerParent parent) {
        super(parent);
        if (parent != null) Kosmetyki.self(Minecraft.getInstance().getUser().getName());
    }

    /** Skin gracza → ten sam skin z peleryną z launchera zamiast tej z konta Mojang, więc nigdy nie widać dwóch naraz. */
    @Override
    public Object apply(Object player, Object skin) {
        String[] worn = Kosmetyki.worn(((Entity) player).getScoreboardName());
        if (worn == null) return skin;
        for (String name : worn) {
            LauncherKosmetyki m = model(name);
            if (m == null || !m.cape) continue;
            PlayerSkin s = (PlayerSkin) skin;
            // bez elytry na teksturze peleryny zostaje ta z konta albo zwykła, inaczej byłaby niewidzialna
            ResourceLocation elytra = m.wings ? m.vanilla : s.elytraTexture() != null ? s.elytraTexture() : s.capeTexture() != null ? s.capeTexture()
                    : ResourceLocation.withDefaultNamespace("textures/entity/elytra.png");
            return new PlayerSkin(s.texture(), s.textureUrl(), m.vanilla, elytra, s.model(), s.secure());
        }
        return skin;
    }

    @Override
    public void render(PoseStack pose, MultiBufferSource buffers, int light, Entity entity, float swing, float swingAmount,
                       float partial, float age, float headYaw, float headPitch) {
        String[] worn = Kosmetyki.worn(entity.getScoreboardName());
        if (worn == null || entity.isInvisible() || !(entity instanceof LivingEntity player)) return;
        float[] weights = weights(player, swingAmount, age);
        int overlay = LivingEntityRenderer.getOverlayCoords(player, 0);
        for (String name : worn) {
            LauncherKosmetyki m = model(name);
            if (m == null || m.vanilla != null || m.hideElytra && player.getItemBySlot(EquipmentSlot.CHEST).is(Items.ELYTRA)
                    || m.hideHelmet && !player.getItemBySlot(EquipmentSlot.HEAD).isEmpty()) continue;
            for (int i = 0; i < m.parents.length; i++) {
                if (m.parents[i] >= 0) continue;
                ModelPart part = part((HumanoidModel) getParentModel(), m.parts[i]);
                if (!part.visible) continue;
                pose.pushPose();
                part.translateAndRotate(pose);
                // z osi części ciała do środka postaci, a potem z układu gry (y w dół) do układu Blockbencha
                pose.translate(-part.getInitialPose().x / 16, (24 - part.getInitialPose().y) / 16, -part.getInitialPose().z / 16);
                pose.mulPose(new Quaternionf().rotationZ((float) Math.PI));
                m.bone(i, pose, buffers, age / 20, weights, light, overlay);
                pose.popPose();
            }
        }
    }

    private static ModelPart part(HumanoidModel m, String name) {
        return switch (name) {
            case "head" -> m.head;
            case "rightArm" -> m.rightArm;
            case "leftArm" -> m.leftArm;
            case "rightLeg" -> m.rightLeg;
            case "leftLeg" -> m.leftLeg;
            default -> m.body;
        };
    }

    /** Udział animacji [stoi, bieg, lot]. Zmienia się przez około 1/3 sekundy, żeby kosmetyk nie przeskakiwał. */
    private static float[] weights(LivingEntity player, float swingAmount, float age) {
        if (MOVES.size() > 500) MOVES.clear();
        float[] s = MOVES.get(player.getId());
        if (s == null) MOVES.put(player.getId(), s = new float[]{0, 0, age});
        float step = Math.min(1, Math.max(0, age - s[2]) * 0.2F);
        s[2] = age;
        s[0] += (Math.min(1, swingAmount * 1.2F) - s[0]) * step;
        s[1] += ((player.onGround() || player.isInWater() ? 0 : 1) - s[1]) * step;
        return new float[]{(1 - s[0]) * (1 - s[1]), s[0] * (1 - s[1]), s[1]};
    }

    private void bone(int i, PoseStack pose, MultiBufferSource buffers, float time, float[] weights, int light, int overlay) {
        float[] r = rest[i], f = {0, 0, 0, 0, 0, 0, 0, 0, 0};
        for (int k = 0; k < 3; k++) if (weights[k] > 0.001F) frame(anims[k] != null ? k : IDLE, i, time, weights[k], f);
        pose.pushPose();
        pose.translate((r[0] + f[3]) / 16, (r[1] + f[4]) / 16, (r[2] + f[5]) / 16);
        float rad = (float) Math.PI / 180;
        pose.mulPose(new Quaternionf().rotationZYX((r[5] + f[2]) * rad, (r[4] + f[1]) * rad, (r[3] + f[0]) * rad));
        // 0 ukrywa kość (tak robią animacje), ale z zerową skalą gra nie policzy oświetlenia
        pose.scale(Math.max(f[6], 0.001F), Math.max(f[7], 0.001F), Math.max(f[8], 0.001F));
        float[] q = quads[i];
        PoseStack.Pose p = pose.last();
        VertexConsumer out = null;
        int texture = -1;
        for (int c = 0; c < q.length; c += QUAD) {
            if (texture != (int) q[c]) out = buffers.getBuffer(RenderType.entityCutoutNoCull(textures[texture = (int) q[c]]));
            for (int v = c + 4; v < c + QUAD; v += VERTEX) {
                out.addVertex(p, q[v] / 16, q[v + 1] / 16, q[v + 2] / 16).setColor(-1).setUv(q[v + 3], q[v + 4])
                        .setOverlay(overlay).setLight(light).setNormal(p, q[c + 1], q[c + 2], q[c + 3]);
            }
        }
        for (int k = i + 1; k < parents.length; k++) if (parents[k] == i) bone(k, pose, buffers, time, weights, light, overlay);
        pose.popPose();
    }

    /** Dodaje do f położenie kości z animacji. Bez animacji: brak ruchu i skala 1. */
    private void frame(int anim, int bone, float time, float weight, float[] f) {
        float[] a = anims[anim] == null ? null : anims[anim][bone];
        if (a == null) {
            for (int k = 6; k < FRAME; k++) f[k] += weight;
            return;
        }
        int n = frames[anim];
        float x = time / lengths[anim] % 1 * n;
        int from = (int) x % n, to = (from + 1) % n;
        for (int k = 0; k < FRAME; k++) f[k] += weight * (a[from * FRAME + k] + (a[to * FRAME + k] - a[from * FRAME + k]) * (x - (int) x));
    }

    /** Model z pamięci albo świeżo wczytany (zmieniony kosmetyk ma nową nazwę). Uszkodzony plik nie może wyłączyć gry, więc wtedy nic nie rysujemy. */
    private static LauncherKosmetyki model(String name) {
        LauncherKosmetyki m = MODELS.get(name);
        if (m != null) return m.broken ? null : m;
        m = new LauncherKosmetyki(null);
        MODELS.put(name, m);
        try {
            m.read(name, JsonParser.parseString(new String(Kosmetyki.file(name), StandardCharsets.UTF_8)).getAsJsonObject());
            return m;
        } catch (Exception e) {
            System.err.println("[Kosmetyki] Zly model " + name + ": " + e);
            m.broken = true;
            return null;
        }
    }

    private void read(String name, JsonObject o) throws Exception {
        if (o.get("v").getAsInt() != 1) throw new IllegalArgumentException("nowsza wersja modelu");
        int skin = o.has("cape") ? o.get("cape").getAsInt() : -1;
        if (o.has("hide")) for (JsonElement h : o.getAsJsonArray("hide")) {
            hideElytra |= h.getAsString().equals("elytra");
            hideHelmet |= h.getAsString().equals("helmet");
        }
        JsonArray list = o.getAsJsonArray("bones");
        int n = list.size();
        parents = new int[n];
        parts = new String[n];
        rest = new float[n][6];
        quads = new float[n][];
        for (int i = 0; i < n; i++) {
            JsonObject b = list.get(i).getAsJsonObject();
            parents[i] = b.get("parent").getAsInt();
            if (parents[i] >= i) throw new IllegalArgumentException("rodzic kosci " + i);
            parts[i] = b.has("part") ? b.get("part").getAsString() : "body";
            for (int k = 0; k < 3; k++) {
                rest[i][k] = b.getAsJsonArray("pivot").get(k).getAsFloat();
                rest[i][k + 3] = b.getAsJsonArray("rotation").get(k).getAsFloat();
            }
            JsonArray q = b.getAsJsonArray("quads");
            quads[i] = new float[q.size() * QUAD];
            for (int k = 0; k < q.size(); k++) copy(q.get(k).getAsJsonArray(), quads[i], k * QUAD, QUAD);
        }
        for (int k = 0; k < 3; k++) {
            JsonObject a = o.getAsJsonObject("anims").getAsJsonObject(ANIMS[k]);
            if (a == null) continue;
            lengths[k] = a.get("length").getAsFloat();
            frames[k] = a.get("frames").getAsInt();
            float[][] bones = new float[n][];
            for (Map.Entry<String, JsonElement> e : a.getAsJsonObject("bones").entrySet()) {
                float[] f = new float[frames[k] * FRAME];
                copy(e.getValue().getAsJsonArray(), f, 0, f.length);
                bones[Integer.parseInt(e.getKey())] = f;
            }
            anims[k] = bones;
        }
        JsonArray t = o.getAsJsonArray("textures");
        textures = new ResourceLocation[t.size()];
        for (int i = 0; i < textures.length; i++) {
            textures[i] = ResourceLocation.fromNamespaceAndPath("launcher", "kosmetyki/" + name + "/" + i);
            byte[] png = Base64.getDecoder().decode(t.get(i).getAsString());
            NativeImage image = NativeImage.read(new ByteArrayInputStream(png));
            if (i == skin) wings = elytra(image);
            Minecraft.getInstance().getTextureManager().register(textures[i], new DynamicTexture(image));
        }
        for (float[] q : quads) for (int c = 0; c < q.length; c += QUAD) if (q[c] < 0 || q[c] >= textures.length) throw new IllegalArgumentException("tekstura");
        cape = o.has("cape");
        if (skin >= 0) vanilla = textures[skin];
    }

    /** Czy na teksturze peleryny narysowana jest też elytra (prawa górna część układu 64×32). */
    private static boolean elytra(NativeImage t) {
        int k = Math.max(1, t.getWidth() / 64);
        for (int y = 2 * k; y < Math.min(22 * k, t.getHeight()); y += k)
            for (int x = 24 * k; x < Math.min(46 * k, t.getWidth()); x += k) if (t.getPixelRGBA(x, y) >>> 24 > 25) return true;
        return false;
    }

    private static void copy(JsonArray from, float[] to, int at, int size) {
        if (from.size() != size) throw new IllegalArgumentException("zla liczba danych");
        for (int k = 0; k < size; k++) to[at + k] = from.get(k).getAsFloat();
    }
}
