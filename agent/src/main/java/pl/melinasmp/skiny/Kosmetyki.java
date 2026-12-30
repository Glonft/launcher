package pl.melinasmp.skiny;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.invoke.MethodHandles;
import java.lang.invoke.MethodType;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.BinaryOperator;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Kosmetyki 3D na graczach, bez moda. {@link Patch} woła {@link #attach} na końcu konstruktora PlayerRenderer, a my
 * dokładamy tam warstwę rysującą modele. Kto co nosi i jak to wygląda, wie tylko panel: pytamy go o graczy, których gra
 * właśnie rysuje, kluczem od launchera. Modele zostają w pamięci, na dysk gracza nic nie zapisujemy.
 */
public final class Kosmetyki {
    /** Klucz podaje launcher tylko dla wersji gry, na której warstwa działa. Nie w argumentach, bo te trafiają do logu. */
    private static final String KEY = System.getenv("LAUNCHER_COSMETICS_KEY");
    private static final Pattern NICK = Pattern.compile("[a-z0-9_]{3,16}");
    private static final Pattern PLAYER = Pattern.compile("\"([a-z0-9_]{3,16})\"\\s*:\\s*\\[([^\\]]*)]");
    private static final Pattern MODEL = Pattern.compile("\"([0-9a-f]{16}-[0-9a-f]{12})\"");
    private static final int MAX_MODEL = 16 * 1024 * 1024;
    private static final long REFRESH = 20_000, FORGET = 60_000, RETRY = 60_000;

    private static String root;
    private static Class<?> layer;
    private static volatile BinaryOperator<Object> skins;
    private static boolean running;
    /** Gracz → kiedy gra go ostatnio rysowała. */
    private static final Map<String, Long> SEEN = new ConcurrentHashMap<>();
    /** Gracz → pobrane już modele, które nosi. Brak wpisu = nic nie nosi. */
    private static volatile Map<String, String[]> wearing = Map.of();
    /** Nasz gracz. Pytamy o niego zawsze, bo w widoku z oczu gra go nie rysuje, a po F5 kosmetyki mają być od razu. */
    private static volatile String self;
    private static final Map<String, byte[]> FILES = new ConcurrentHashMap<>();

    private Kosmetyki() {}

    /** skins = adres skinów w panelu (…/api/auth/skins/). */
    public static void init(String skins) {
        root = skins.replaceFirst("skins/?$", "");
    }

    public static boolean enabled() {
        return root != null && KEY != null && !KEY.isBlank();
    }

    /** lookup pochodzi z PlayerRenderer, więc klasa warstwy powstaje obok niego i widzi klasy gry. */
    public static void attach(Object renderer, MethodHandles.Lookup lookup) {
        try {
            synchronized (Kosmetyki.class) {
                if (layer == null) {
                    try (InputStream in = Kosmetyki.class.getResourceAsStream("/kosmetyki/LauncherKosmetyki.bin")) {
                        layer = lookup.defineClass(in.readAllBytes());
                    }
                }
            }
            ClassLoader game = renderer.getClass().getClassLoader();
            Class<?> parent = Class.forName("net.minecraft.client.renderer.entity.RenderLayerParent", false, game);
            Class<?> base = Class.forName("net.minecraft.client.renderer.entity.layers.RenderLayer", false, game);
            Object l = layer.getConstructor(parent).newInstance(renderer);
            lookup.findVirtual(lookup.lookupClass(), "addLayer", MethodType.methodType(boolean.class, base)).invoke(renderer, l);
            @SuppressWarnings("unchecked") BinaryOperator<Object> s = (BinaryOperator<Object>) l;
            skins = s;
            start();
        } catch (Throwable e) {
            System.err.println("[Kosmetyki] Wylaczone: " + e);
        }
    }

    // ---------- wywoływane z warstwy (główny wątek gry, więc bez sieci) ----------

    /** Skin, z którym gra ma narysować gracza (z peleryną z launchera, jeśli ją nosi). Przy błędzie zostaje zwykły. */
    public static Object skin(Object player, Object skin) {
        BinaryOperator<Object> s = skins;
        if (s == null || skin == null) return skin;
        try {
            return s.apply(player, skin);
        } catch (Throwable e) {
            skins = null;
            System.err.println("[Kosmetyki] Peleryny wylaczone: " + e);
            return skin;
        }
    }

    public static void self(String nick) {
        self = nick.toLowerCase(Locale.ROOT);
    }

    /** Modele, które nosi gracz, albo null. */
    public static String[] worn(String nick) {
        String n = nick.toLowerCase(Locale.ROOT);
        SEEN.put(n, System.currentTimeMillis());
        return wearing.get(n);
    }

    public static byte[] file(String model) {
        return FILES.get(model);
    }

    // ---------- wątek w tle ----------

    private static synchronized void start() {
        if (running) return;
        running = true;
        Thread t = new Thread(Kosmetyki::loop, "Launcher-kosmetyki");
        t.setDaemon(true);
        t.start();
    }

    private static void loop() {
        Set<String> asked = Set.of();
        long next = 0;
        while (true) {
            try {
                Thread.sleep(1000);
                long now = System.currentTimeMillis();
                SEEN.values().removeIf(at -> now - at > FORGET);
                String me = self;
                if (me != null) SEEN.put(me, now);
                List<String> nicks = new ArrayList<>();
                for (String n : SEEN.keySet()) if (NICK.matcher(n).matches() && nicks.size() < 300) nicks.add(n);
                // nowego gracza sprawdzamy od razu, resztę co jakiś czas
                if (nicks.isEmpty() || now < next && asked.containsAll(nicks)) continue;
                refresh(nicks);
                asked = Set.copyOf(nicks);
                next = now + REFRESH;
            } catch (Refused e) {
                System.err.println("[Kosmetyki] Panel odmowil: " + e.getMessage() + ". Uruchom gre jeszcze raz z launchera.");
                return;
            } catch (Throwable e) {
                System.err.println("[Kosmetyki] Panel nie odpowiada (" + e + "), zostaje to, co juz widac.");
                try {
                    Thread.sleep(RETRY);
                } catch (InterruptedException i) {
                    return;
                }
            }
        }
    }

    private static void refresh(List<String> nicks) throws IOException {
        String json = new String(post("wear", "\"nicks\":[\"" + String.join("\",\"", nicks) + "\"]", 1024 * 1024), StandardCharsets.UTF_8);
        // gracz, którego teraz nie widać, zachowuje to, co miał: gdy wróci, kosmetyk nie zniknie na chwilę, a panel zaraz potwierdzi
        Map<String, String[]> now = wearing.size() > 1000 ? new HashMap<>() : new HashMap<>(wearing);
        now.keySet().removeAll(Set.copyOf(nicks));
        Matcher p = PLAYER.matcher(json);
        while (p.find()) {
            List<String> models = new ArrayList<>();
            Matcher m = MODEL.matcher(p.group(2));
            while (m.find()) if (load(m.group(1))) models.add(m.group(1));
            if (!models.isEmpty()) now.put(p.group(1), models.toArray(new String[0]));
        }
        wearing = Map.copyOf(now);
    }

    /** Pobiera model, jeśli go jeszcze nie ma. false = panel już go nie daje, np. ktoś właśnie zdjął kosmetyk. */
    private static boolean load(String model) throws IOException {
        if (FILES.containsKey(model)) return true;
        byte[] b = post("model", "\"model\":\"" + model + "\"", MAX_MODEL);
        if (b == null) return false;
        FILES.put(model, b);
        return true;
    }

    private static final class Refused extends IOException {
        Refused(String m) {
            super(m);
        }
    }

    /** Odpowiedź panelu albo null przy 404. */
    private static byte[] post(String what, String body, int max) throws IOException {
        HttpURLConnection c = (HttpURLConnection) URI.create(root + what).toURL().openConnection();
        c.setConnectTimeout(5000);
        c.setReadTimeout(10_000);
        c.setRequestMethod("POST");
        c.setDoOutput(true);
        c.setRequestProperty("Content-Type", "application/json");
        c.setRequestProperty("User-Agent", "MelinaSMP-Launcher");
        try (OutputStream out = c.getOutputStream()) {
            out.write(("{\"key\":\"" + KEY + "\"," + body + "}").getBytes(StandardCharsets.UTF_8));
        }
        int code = c.getResponseCode();
        if (code == 404 && what.equals("model")) return null;
        if (code == 401) throw new Refused("HTTP 401");
        if (code != 200) throw new IOException("HTTP " + code);
        try (InputStream in = c.getInputStream()) {
            byte[] b = in.readNBytes(max + 1);
            if (b.length > max) throw new IOException("za duza odpowiedz");
            return b;
        }
    }
}
