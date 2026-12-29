package pl.melinasmp.skiny;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Base64;
import java.util.Locale;
import java.util.Map;
import java.util.Properties;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Skąd gra ma wziąć skina gracza: panel (konto z hasłem) → skin podany przez serwer gry → Mojang.
 * Od Mojang po samym nicku tylko wtedy, gdy panel nie zna gracza (gra bez launchera). Konto z hasłem bez skina ma
 * domyślnego, bo jego nick może należeć do kogoś innego z premium.
 * Metody publiczne woła zmieniona authlib. Klasa używa tylko Javy, a obiekty gry obsługuje przez refleksję,
 * bo nie widzi jej klas.
 */
public final class Skins {
    private static final Pattern NICK = Pattern.compile("[A-Za-z0-9_]{3,16}");
    private static final Pattern TEXTURE = Pattern.compile("\"(slim|default)\"\\s*:\\s*\"([0-9a-f]{40})\"");
    private static final Pattern PREMIUM = Pattern.compile("\"premium\"\\s*:\\s*\"([0-9a-f]{32})\"");
    private static final Pattern PROFILE_NAME = Pattern.compile("\"profileName\"\\s*:\\s*\"([^\"]+)\"");
    private static final Pattern VALUE = Pattern.compile("\"value\"\\s*:\\s*\"([^\"]+)\"");
    private static final Pattern SIGNATURE = Pattern.compile("\"signature\"\\s*:\\s*\"([^\"]+)\"");

    /** Losowe przy każdym starcie – serwer gry nie może podszyć się pod wpis łatki. */
    private static final String SECRET = "skiny-" + UUID.randomUUID();
    /** Wpisy oddane grze → tekstury, które podał serwer (albo NONE). */
    private static final Map<String, Object> ORIGINAL = new ConcurrentHashMap<>();
    private static final Object NONE = new Object();
    private static final Map<String, Cached<String>> PANEL = new ConcurrentHashMap<>();
    private static final Map<String, Cached<String[]>> MOJANG = new ConcurrentHashMap<>();

    /** Odpowiedzi panelu bez skina: konto z hasłem i gracz, którego panel nie zna. */
    private static final String ACCOUNT = "account";
    private static final String UNKNOWN = "unknown";
    private static final Pattern IS_ACCOUNT = Pattern.compile("\"account\"\\s*:\\s*true");
    private static final Pattern ID = Pattern.compile("\"id\"\\s*:\\s*\"([0-9a-f]{32})\"");

    private static String root;
    private static final Map<String, Cached<String>> IDS = new ConcurrentHashMap<>();
    private static File lastFile;
    private static final Properties LAST = new Properties();
    private static volatile long panelDownUntil;

    private record Cached<T>(T value, long until) {}

    private Skins() {}

    public static void init(String panelRoot, File file) {
        root = panelRoot.endsWith("/") ? panelRoot : panelRoot + "/";
        lastFile = file;
        try (InputStream in = Files.newInputStream(file.toPath())) {
            LAST.load(in);
        } catch (IOException | IllegalArgumentException e) {
            // pierwsze uruchomienie albo uszkodzony plik
        }
    }

    // ---------- wywoływane z authlib ----------

    /** getPackedTextures (główny wątek gry, więc bez sieci): oddaje wpis zastępczy, który rozwinie {@link #resolve}. */
    public static Object pack(Object profile, Object original) {
        try {
            String nick = (String) get(profile, "getName", "name");
            UUID id = (UUID) get(profile, "getId", "id");
            // id w wersji 3 mają gracze serwerów offline; prawdziwe konta i postacie z modów zostają bez zmian
            if (nick == null || id == null || id.version() != 3 || !NICK.matcher(nick).matches()) return original;
            String key = SECRET + ":" + nick.toLowerCase(Locale.ROOT);
            Object p = property(profile.getClass().getClassLoader(), key, null);
            ORIGINAL.put(key, original == null ? NONE : original);
            return p;
        } catch (Throwable e) {
            return original;
        }
    }

    /** unpackTextures (wątek w tle): zamienia wpis zastępczy na prawdziwe tekstury. */
    public static Object resolve(Object property) {
        try {
            if (property == null || !(get(property, "value") instanceof String key) || !key.startsWith(SECRET + ":")) return property;
            String nick = key.substring(SECRET.length() + 1);
            Object original = ORIGINAL.getOrDefault(key, NONE);
            String found = panel(nick);
            boolean premium = found != null && found.startsWith("premium ");
            boolean unknown = UNKNOWN.equals(found);
            String[] t = found == null || premium || unknown || found.equals(ACCOUNT) ? null : own(found);
            if (t == null && original != NONE && (premium || unknown || !byNick(original, nick))) return original;
            if (premium) t = mojang(found.substring(8));
            if (unknown) t = mojangByNick(nick);
            if (t == null) t = new String[]{encode("{}"), null};
            return property(property.getClass().getClassLoader(), t[0], t[1]);
        } catch (Throwable e) {
            System.err.println("[Skiny] " + e);
            return property;
        }
    }

    /**
     * getPropertySignatureState i isAllowedTextureDomain: gra pokazuje tylko tekstury podpisane przez Mojang i z jego
     * adresów, więc dopuszczamy jeszcze wpisy i adresy panelu.
     */
    public static boolean ours(Object x) {
        try {
            if (x instanceof String url) return url.startsWith(root + "textures/");
            return x != null && SECRET.equals(get(x, "signature"));
        } catch (Throwable e) {
            return false;
        }
    }

    // ---------- źródła skinów: { value, signature } albo null ----------

    /** Odpowiedź panelu: "slim <hash>", "default <hash>", "premium <id konta>", ACCOUNT, UNKNOWN albo null (panel nie odpowiada). */
    private static String panel(String nick) {
        long now = System.currentTimeMillis();
        Cached<String> c = PANEL.get(nick);
        if (c != null && c.until > now) return c.value;
        String found = null;
        if (now >= panelDownUntil) {
            try {
                String json = fetch(root + nick + ".json", true);
                Matcher m = TEXTURE.matcher(json);
                Matcher p = PREMIUM.matcher(json);
                if (m.find()) found = m.group(1) + " " + m.group(2);
                else if (p.find()) found = "premium " + p.group(1);
                remember(nick, found);
                if (found == null) found = IS_ACCOUNT.matcher(json).find() ? ACCOUNT : UNKNOWN;
            } catch (IOException e) {
                System.err.println("[Skiny] Panel nie odpowiada (" + e + "), zostaja ostatnio pobrane skiny.");
                panelDownUntil = System.currentTimeMillis() + 60_000;
                found = last(nick);
            }
        } else {
            found = last(nick);
        }
        PANEL.put(nick, new Cached<>(found, System.currentTimeMillis() + 15_000));
        return found;
    }

    private static String[] own(String found) {
        String[] s = found.split(" ");
        String model = s[0].equals("slim") ? ",\"metadata\":{\"model\":\"slim\"}" : "";
        return new String[]{encode("{\"textures\":{\"SKIN\":{\"url\":\"" + root + "textures/" + s[1] + "\"" + model + "}}}"), SECRET};
    }

    private static String[] mojang(String id) {
        long now = System.currentTimeMillis();
        Cached<String[]> c = MOJANG.get(id);
        if (c != null && c.until > now) return c.value;
        String[] t = null;
        long minutes = 10;
        try {
            String profile = orEmpty(fetch("https://sessionserver.mojang.com/session/minecraft/profile/" + id + "?unsigned=false", false));
            Matcher v = VALUE.matcher(profile);
            Matcher s = SIGNATURE.matcher(profile);
            if (v.find() && s.find()) t = new String[]{v.group(1), s.group(1)};
        } catch (IOException e) {
            minutes = 1;
        }
        MOJANG.put(id, new Cached<>(t, System.currentTimeMillis() + minutes * 60_000));
        return t;
    }

    /** Skin gracza premium o tym nicku albo null. Błąd sieci zapamiętujemy krócej niż brak takiego gracza. */
    private static String[] mojangByNick(String nick) {
        long now = System.currentTimeMillis();
        Cached<String> c = IDS.get(nick);
        if (c == null || c.until <= now) {
            String id = null;
            long minutes = 10;
            try {
                Matcher m = ID.matcher(orEmpty(fetch("https://api.mojang.com/users/profiles/minecraft/" + nick, false)));
                if (m.find()) id = m.group(1);
            } catch (IOException e) {
                minutes = 1;
            }
            c = new Cached<>(id, now + minutes * 60_000);
            IDS.put(nick, c);
        }
        return c.value == null ? null : mojang(c.value);
    }

    /** Czy serwer gry podał skina gracza premium o tym nicku (robią tak mody, które same szukają skina po nicku). */
    private static boolean byNick(Object original, String nick) throws ReflectiveOperationException {
        String json = new String(Base64.getMimeDecoder().decode((String) get(original, "value")), StandardCharsets.UTF_8);
        Matcher m = PROFILE_NAME.matcher(json);
        return m.find() && m.group(1).equalsIgnoreCase(nick);
    }

    /** Treść odpowiedzi albo null, gdy nie ma takiego gracza (missing = oddaj wtedy treść odpowiedzi 404). */
    private static String fetch(String url, boolean missing) throws IOException {
        HttpURLConnection c = (HttpURLConnection) URI.create(url).toURL().openConnection();
        c.setConnectTimeout(4000);
        c.setReadTimeout(4000);
        c.setRequestProperty("User-Agent", "MelinaSMP-Launcher");
        int code = c.getResponseCode();
        if (code == 204 || code == 404 && !missing) return null;
        if (code != 200 && code != 404) throw new IOException("HTTP " + code);
        try (InputStream in = code == 200 ? c.getInputStream() : c.getErrorStream()) {
            if (in == null) return "";
            return new String(in.readNBytes(64 * 1024), StandardCharsets.UTF_8);
        }
    }

    // ---------- ostatnio pobrane skiny (obrazki trzyma sama gra) ----------

    private static String last(String nick) {
        String s = LAST.getProperty(nick);
        return s != null && s.matches("(slim|default) [0-9a-f]{40}|premium [0-9a-f]{32}") ? s : null;
    }

    private static void remember(String nick, String found) {
        synchronized (LAST) {
            Object old = found == null ? LAST.remove(nick) : LAST.setProperty(nick, found);
            if (found == null ? old == null : found.equals(old)) return;
            try (OutputStream out = Files.newOutputStream(lastFile.toPath())) {
                LAST.store(out, null);
            } catch (IOException e) {
                System.err.println("[Skiny] Nie udalo sie zapisac " + lastFile + ": " + e);
            }
        }
    }

    // ---------- pomocnicze ----------

    private static String orEmpty(String s) {
        return s == null ? "" : s;
    }

    private static String encode(String json) {
        return Base64.getEncoder().encodeToString(json.getBytes(StandardCharsets.UTF_8));
    }

    private static Object property(ClassLoader loader, String value, String signature) throws ReflectiveOperationException {
        return Class.forName("com.mojang.authlib.properties.Property", true, loader)
                .getConstructor(String.class, String.class, String.class).newInstance("textures", value, signature);
    }

    /** Wynik pierwszej istniejącej metody (nazwy zmieniały się między wersjami gry). */
    private static Object get(Object o, String... names) throws ReflectiveOperationException {
        for (String n : names) {
            try {
                return o.getClass().getMethod(n).invoke(o);
            } catch (NoSuchMethodException e) {
                // następna nazwa
            }
        }
        throw new NoSuchMethodException(o.getClass() + " " + names[0]);
    }
}
