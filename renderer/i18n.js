// Język launchera: PL (domyślnie) albo EN. Tłumaczymy gotowe napisy na ekranie – także te, które kod
// wstawia później – więc reszta launchera nie musi nic wiedzieć o języku.
(function () {
  const EN = {
    // pasek boczny, okno
    'Graj': 'Play', 'Uruchom grę': 'Launch game', 'Gra uruchomiona': 'Game running', 'Gracze online': 'Players online', 'Pamięć dla gry': 'Memory for the game', 'Status serwera': 'Server status', 'Gracze': 'Players', 'Wydarzenia': 'Events', 'Dodatki': 'Add-ons', 'Changelog': 'Changelog',
    'Moje mody': 'My mods', 'Ustawienia': 'Settings', 'Wyloguj': 'Log out', 'Skin i peleryna': 'Skin & cape',
    'Minimalizuj': 'Minimize', 'Maksymalizuj': 'Maximize', 'Przywróć': 'Restore', 'Zamknij': 'Close', 'Menu': 'Menu',
    'Język': 'Language', 'Język / Language': 'Język / Language',
    // ekran Start
    'Status': 'Status', 'Ping': 'Ping', 'Online': 'Online', 'Offline': 'Offline', 'Gotowy': 'Ready',
    'Odśwież status': 'Refresh status', 'Więcej': 'More', 'Więcej opcji': 'More options',
    'Uruchom bez moich modów': 'Launch without my mods', 'Napraw pliki gry': 'Repair game files',
    'Otwórz folder gry': 'Open game folder', 'Pokaż log': 'Show log', 'Ukryj log': 'Hide log', 'Log': 'Log', 'Zamknij log': 'Close log',
    'Przeglądaj': 'Browse', 'Wszystkie': 'All', 'Najnowsze wydarzenia': 'Latest events', 'Czytaj więcej': 'Read more',
    'Brak aktualności.': 'No news yet.', 'Ładowanie…': 'Loading…', 'Poprzednie': 'Previous', 'Następne': 'Next',
    'Społeczność': 'Community', 'Dołącz do naszego Discorda': 'Join our Discord', 'Kliknij, żeby dołączyć!': 'Click to join!',
    'Uruchamianie jako': 'Launching as', 'Anuluj': 'Cancel', 'Proszę czekać…': 'Please wait…',
    'Nie masz jeszcze własnych modów. Dodaj minimapę, zoom albo shadery.': "You don't have any mods of your own yet. Add a minimap, zoom or shaders.",
    'Zaktualizuj': 'Update', 'Później': 'Later', 'Uruchom ponownie i zaktualizuj': 'Restart and update', 'Pokaż plik': 'Show file',
    'Masz najnowszą wersję launchera.': 'You have the latest launcher version.', 'Tryb deweloperski, aktualizacje wyłączone.': 'Developer mode, updates disabled.',
    // ban
    'Masz bana': 'You are banned', 'Masz bana na tym serwerze.': 'You are banned from this server.', 'Powód': 'Reason', 'Koniec bana': 'Ban ends', 'Ban na stałe': 'Permanent ban',
    'Nie możesz logować się ani grać na tym serwerze.': 'You cannot log in or play on this server.', 'Ten ban obejmuje Twój adres IP. Nie możesz logować się ani grać na tym serwerze.': 'This ban covers your IP address. You cannot log in or play on this server.',
    // Moje mody: sprawdzanie aktualizacji, logowanie
    'Sprawdzanie aktualizacji…': 'Checking for updates…', 'Aktualizacja nie jest jeszcze pobrana.': 'The update has not been downloaded yet.', 'Zamknij grę przed aktualizacją launchera.': 'Close the game before updating the launcher.', 'Ta aktualizacja jest wymagana przez serwer.': 'This update is required by the server.',
    'Pobrana aktualizacja ma zły hash. Spróbuję później.': 'The downloaded update has a wrong hash. Will try again later.',
    'Sprawdzam…': 'Checking…', 'Wszystko aktualne (sprawdzane przez Modrinth).': 'Everything is up to date (checked on Modrinth).', 'Aktualizuj': 'Update',
    'Zapomnij to konto': 'Forget this account', 'Zaloguj na zapamiętane konto': 'Log in to the remembered account', 'Zamknij': 'Close',
    // edytor motywu, ustawienia (0.12)
    'Załóż': 'Wear', 'Zdejmij': 'Take off', 'Nie masz tego kosmetyku.': "You don't have this cosmetic.",
    'Peleryny': 'Capes', 'Zdejmij z podglądu': 'Remove from preview', 'Pokaż na postaci': 'Show on character', 'Zdobyty': 'Owned', 'Kup': 'Buy', 'Z eventu': 'From an event', 'Sklep jeszcze nie działa': 'The shop is not open yet',
    'Kosmetyki są teraz niedostępne.': 'Cosmetics are unavailable right now.', 'Nie udało się wczytać obrazka.': "Couldn't load the image.",
    'Motywy': 'Themes', 'Motywy launchera': 'Launcher themes', 'Własny motyw': 'Custom theme', 'Zmień kolory i tło': 'Change colours and background', 'Ustaw własne kolory i tło': 'Set your own colours and background', 'Motyw serwera': 'Server theme',
    'Edytor motywu': 'Theme editor', 'Palety': 'Palettes', 'Tła': 'Backgrounds', 'Efekty': 'Effects', 'Ogólne': 'General', 'Zapisz i zamknij': 'Save and close',
    'Kolor wiodący (Primary)': 'Primary colour', 'Kolor dodatkowy': 'Secondary colour', 'Tło ciemniejsze (Główne)': 'Darker background (main)', 'Tło karty (Przezroczyste)': 'Card background (transparent)',
    'Winieta': 'Vignette', 'Obrazek tła': 'Background image', 'Zmień obrazek…': 'Change image…', 'Usuń obrazek': 'Remove image', 'Wybierz z gotowych': 'Choose a preset',
    'Przyciemnienie': 'Dimming', 'Rozmycie': 'Blur', 'Gradient główny': 'Main gradient', 'Kąt gradientu': 'Gradient angle', 'Cień glow': 'Glow', 'Cień karty': 'Card shadow',
    'Animacja': 'Animation', 'Brak': 'None', 'Płynne tło': 'Flowing background', 'Pulsowanie przycisku Graj': 'Pulsing Play button', 'Powolne przybliżanie tła': 'Slow background zoom',
    'Latające emoji': 'Floating emoji', 'Ilość': 'Amount', 'Prędkość': 'Speed', 'Nazwa motywu': 'Theme name', 'Mój motyw': 'My theme',
    'Bez obrazka, sam kolor tła': 'No image, background colour only', 'PNG, JPG lub WEBP, do 10 MB. Możesz też przeciągnąć plik na podgląd.': 'PNG, JPG or WEBP, up to 10 MB. You can also drop a file on the preview.',
    'Odcienie przycisków, najechania i kolor tekstu launcher dobiera sam do jasności kolorów.': 'Button shades, hover and text colour are picked automatically from your colours.',
    'Noc': 'Night', 'Ocean': 'Ocean', 'Las': 'Forest', 'Sakura': 'Sakura', 'Wulkan': 'Volcano', 'Czarna dziura': 'Black hole', 'Mroźne szczyty': 'Frozen peaks', 'Pustynia': 'Desert', 'Edytuj': 'Edit', 'Usuń': 'Delete',
    'Ustawienia gry': 'Game settings', 'Ustawienia konta': 'Account settings', 'Ustawienia launchera': 'Launcher settings', 'Tryb wyświetlania': 'Display mode', 'Pamięć RAM': 'RAM',
    'Okno': 'Window', 'Pełny ekran': 'Fullscreen', 'Po uruchomieniu gry': 'After launching the game', 'Zminimalizuj launcher': 'Minimize the launcher', 'Zostaw launcher otwarty': 'Keep the launcher open',
    'Przezroczystość kart': 'Card transparency', 'Natężenie poświaty': 'Glow strength', 'Pamięć RAM dla gry': 'RAM for the game',
    'Adres e-mail': 'E-mail address', 'Nowy e-mail': 'New e-mail', 'Zmień email': 'Change e-mail', 'Zmieniono e-mail': 'E-mail changed',
    'Discord Rich Presence': 'Discord Rich Presence', 'Przycisk „Dołącz do Discorda” w statusie': '“Join Discord” button in status', 'Animacje': 'Animations', 'Rozmiar interfejsu': 'Interface size',
    'Automatycznie (dopasowany do monitora)': 'Automatic (fits your monitor)', 'Folder instalacji': 'Installation folder', 'Zmień folder': 'Change folder', 'Domyślny': 'Default', 'Otwórz folder': 'Open folder',
    'Przenoszenie plików': 'Moving files', 'Przenoszenie zakończone sukcesem': 'Files moved successfully', 'Naprawa': 'Repair', 'Napraw instalację': 'Repair installation',
    'Pobiera od nowa Javę, silnik gry i biblioteki oraz sprawdza mody. Światy i ustawienia zostają.': 'Re-downloads Java, the game engine and libraries and checks mods. Worlds and settings stay.',
    'Zapisano ustawienia': 'Settings saved',
    // motywy launchera, aktualizacja
    'Motywy launchera': 'Launcher themes', 'Wszystkie motywy są dostępne dla każdego gracza': 'All themes are available to every player',
    'Motyw serwera': 'Server theme', 'Wygląd ustawiony przez administrację': 'Look set by the admins', 'Motywy': 'Themes',
    'Własny motyw': 'Custom theme', 'Ustaw własne kolory i tło': 'Set your own colours and background', 'Edytuj motyw': 'Edit theme',
    'Masz już 10 własnych motywów. Usuń któryś, żeby dodać nowy': 'You already have 10 custom themes. Delete one to add a new one',
    'Masz już 10 własnych motywów. Usuń któryś, żeby dodać nowy.': 'You already have 10 custom themes. Delete one to add a new one.',
    'Edytuj': 'Edit', 'Nazwa motywu': 'Theme name', 'Mój motyw': 'My theme', 'Kolory': 'Colours', 'Tło': 'Background',
    'Kolor akcentu': 'Accent colour', 'Przycisk Graj, linki, aktywne ikony': 'Play button, links, active icons', 'Kolor tła': 'Background colour',
    'Widoczny bez obrazka i na brzegach': 'Shown without an image and at the edges', 'Kolor kafelków': 'Tile colour', 'Karty i panele': 'Cards and panels',
    'Drugi kolor': 'Second colour', 'Pobieranie w tle, mody z paczki': 'Background downloads, pack mods',
    'Bez obrazka, sam kolor tła': 'No image, background colour only', 'Zmień obrazek…': 'Change image…', 'Usuń obrazek': 'Remove image',
    'PNG, JPG lub WEBP, do 10 MB. Możesz też przeciągnąć plik na podgląd.': 'PNG, JPG or WEBP, up to 10 MB. You can also drop a file on the preview.',
    'Wybierz z gotowych': 'Pick a ready one', 'Przyciemnienie:': 'Dim:', 'Rozmycie:': 'Blur:', 'Zapisz': 'Save', 'Przywróć domyślne': 'Reset to default',
    'Wybierz obrazek PNG, JPG albo WEBP.': 'Choose a PNG, JPG or WEBP image.', 'Obrazek jest za duży (maksymalnie 10 MB).': 'The image is too big (10 MB max).',
    'To nie jest obrazek PNG, JPG ani WEBP.': 'This is not a PNG, JPG or WEBP image.',
    'Nie znaleziono pliku tła tego motywu. Launcher używa samego koloru tła. Wybierz obrazek jeszcze raz w edycji motywu.': "This theme's background file was not found. The launcher uses the background colour only. Pick the image again in the theme editor.",
    'Granat, nocne góry i księżyc': 'Navy, night mountains and the moon', 'Netherrack, lawa i jasne iskry': 'Netherrack, lava and bright sparks',
    'Pływające wyspy i fioletowa pustka': 'Floating islands and a purple void', 'Zielone wzgórza o zmierzchu': 'Green hills at dusk',
    'Dno oceanu, wodorosty i promienie': 'Ocean floor, kelp and light rays', 'Ośnieżone góry i padający śnieg': 'Snowy peaks and falling snow',
    'Zachód słońca nad wydmami': 'Sunset over the dunes', 'Las': 'Forest', 'Głębiny': 'The Deep',
    'Mroźne szczyty': 'Frozen Peaks', 'Pustynia': 'Desert', 'Dostępna aktualizacja launchera': 'Launcher update available',
    'Nie udało się pobrać aktualizacji. Kliknij, aby spróbować ponownie': "Couldn't download the update. Click to try again",
    // gracze
    'Wczytuję listę graczy…': 'Loading players…', 'Nikogo nie ma, bądź pierwszy!': 'Nobody is online, be the first!',
    'gracz': 'player', 'gracze': 'players', 'graczy': 'players',
    // changelog
    'Launcher': 'Launcher', 'Server': 'Server', 'Brak wpisów.': 'No entries.',
    'Administracja nie dodała jeszcze żadnych zmian serwera.': "The admins haven't added any server changes yet.",
    'Co nowego': "What's new", 'OK': 'OK', 'Pełna lista zmian': 'Full changelog',
    // logowanie
    'Logowanie do': 'Log in to', 'Zaloguj się do launchera korzystając z jednego z dostępnych sposobów': 'Log in to the launcher using one of the available methods',
    'Zapisane konta': 'Saved accounts', 'lub nowe konto': 'or a new account', 'lub': 'or', 'albo': 'or',
    'Podaj nick (non-premium)': 'Enter your nickname (non-premium)', 'Zaloguj się przez Microsoft (premium)': 'Log in with Microsoft (premium)',
    'Konto Microsoft': 'Microsoft account', 'Konto non-premium': 'Non-premium account', 'Konto serwera': 'Server account', 'Konto bez hasła': 'Account without password',
    'Podaj nick': 'Enter your nickname', 'Podaj hasło': 'Enter your password', 'Zapamiętaj mnie': 'Remember me', 'Zaloguj się': 'Log in',
    'Zapomniałem hasła': 'I forgot my password', 'Zaloguj się przez Microsoft': 'Log in with Microsoft', 'Nie masz konta?': "Don't have an account?",
    'Zarejestruj się': 'Sign up', 'Wróć do logowania': 'Back to login', 'Nick lub e-mail...': 'Nickname or e-mail...', 'Wyślij link': 'Send link',
    'Podaj swój nick z gry lub e-mail przypisany do konta, a wyślemy ci link do zresetowania hasła.': "Enter your in-game nickname or the e-mail linked to your account and we'll send you a password reset link.",
    'Rejestracja': 'Sign up', 'Konto dla graczy bez Minecrafta premium.': 'An account for players without Minecraft premium.',
    'Podaj nick...': 'Enter nickname...', 'Podaj email...': 'Enter e-mail...', 'Podaj hasło...': 'Enter password...', 'Powtórz hasło...': 'Repeat password...',
    'Masz już konto?': 'Already have an account?', 'Pokaż hasło': 'Show password', 'Ukryj hasło': 'Hide password',
    'Uzupełnij wszystkie pola': 'Fill in all fields', 'Hasła nie są takie same': "Passwords don't match", 'Niepoprawny adres e-mail': 'Invalid e-mail address',
    'Hasło musi mieć co najmniej 8 znaków': 'Password must be at least 8 characters', 'Nick: 3–16 znaków, tylko litery, cyfry i _': 'Nickname: 3–16 characters, letters, digits and _ only',
    'Nieprawidłowy nick lub hasło.': 'Wrong nickname or password.', 'Jeśli konto istnieje, wysłaliśmy link na podany adres.': "If the account exists, we've sent a link to its e-mail.",
    'Potwierdź e-mail': 'Confirm your e-mail', 'Potwierdź': 'Confirm', 'Kod z maila': 'Code from the e-mail', 'Wróć': 'Back', 'Wyślij kod ponownie': 'Send the code again', 'Wysłaliśmy nowy kod.': "We've sent a new code.",
    'Nie ma maila? Sprawdź folder spam.': 'No e-mail? Check your spam folder.', 'Ten kod już nie działa. Wyślij nowy.': 'This code no longer works. Send a new one.',
    'Błędny kod. Przepisz go z najnowszego maila.': 'Wrong code. Copy it from the latest e-mail.', 'Za dużo błędnych prób. Wyślij nowy kod.': 'Too many wrong attempts. Send a new code.',
    'Nie udało się wysłać maila z kodem. Sprawdź adres e-mail albo spróbuj ponownie później.': "Couldn't send the e-mail with the code. Check the address or try again later.",
    'Ten nick jest już zajęty.': 'This nickname is already taken.', 'Ten e-mail jest już przypisany do innego konta.': 'This e-mail is already used by another account.',
    'Podaj hasło, żeby zalogować się na to konto.': 'Enter the password to log in to this account.', 'Sesja wygasła. Zaloguj się ponownie.': 'Session expired. Please log in again.',
    'Brak połączenia z serwerem logowania. Sprawdź internet i spróbuj ponownie.': 'Cannot reach the login server. Check your internet connection and try again.',
    'Za dużo prób. Spróbuj ponownie za kilka minut.': 'Too many attempts. Try again in a few minutes.',
    'Za dużo prób. Spróbuj ponownie za kilka minut.': 'Too many attempts. Try again in a few minutes.',
    // dodatki
    'Dodatkowe pliki od administracji, które możesz włączyć, jeśli chcesz. Zmiany zadziałają przy najbliższym kliknięciu „Graj”.': 'Extra files from the admins that you can turn on if you like. Changes apply the next time you click “Play”.',
    'Paczka nie ma jeszcze dodatków do wyboru.': 'The pack has no optional add-ons yet.',
    'Zastąpi Twoje obecne dane tego dodatku (kopia zostanie zachowana jako plik .kopia). Pobiera się w tle, możesz grać w trakcie.': 'Replaces your current data for this add-on (a backup is kept as a .kopia file). Downloads in the background, you can play meanwhile.',
    'Włączasz i wyłączasz w oknie Dodatki (pasek boczny)': 'Turn it on and off on the Add-ons page (sidebar)',
    // moje mody
    'Mody': 'Mods', 'Shadery': 'Shaders', 'Paczki tekstur': 'Resource packs', 'Zainstalowane': 'Installed', 'więcej': 'more',
    'Sortuj': 'Sort', 'Sortowanie': 'Sorting', 'Najpopularniejsze': 'Most popular', 'Najnowsze': 'Newest', 'Ostatnio zaktualizowane': 'Recently updated',
    'Kategorie': 'Categories', 'Przeciągnij tutaj plik': 'Drop a file here:', 'wybierz z dysku': 'pick from disk',
    'Szukaj': 'Search', 'Szukaj w Modrinth, np. minimap, zoom, sound…': 'Search Modrinth, e.g. minimap, zoom, sound…',
    'Szukaj shaderów, np. Complementary, BSL…': 'Search shaders, e.g. Complementary, BSL…',
    'Szukaj paczek tekstur, np. Faithful, Fresh Animations…': 'Search resource packs, e.g. Faithful, Fresh Animations…',
    'Szukaj wśród zainstalowanych modów…': 'Search installed mods…', 'Twoje mody': 'Your mods', 'Sprawdź aktualizacje': 'Check for updates',
    'Popularne w Modrinth': 'Popular on Modrinth', 'Pokaż więcej': 'Show more', 'Zainstaluj': 'Install', 'Odinstaluj': 'Uninstall',
    'Wyłącz': 'Disable', 'Włącz': 'Enable', 'wyłączony': 'disabled', 'Dodaję…': 'Adding…', 'W paczce 🔒': 'In pack 🔒', 'z dysku': 'from disk',
    'Otwórz stronę na Modrinth': 'Open the Modrinth page', 'Ten mod jest już w paczce serwera': 'This mod is already in the server pack',
    'Nie masz jeszcze własnych modów.': "You don't have any mods of your own yet.", 'Nie masz jeszcze shaderów.': "You don't have any shaders yet.",
    'Nic nie znaleziono. Spróbuj innej nazwy (najlepiej po angielsku) albo innej kategorii.': 'Nothing found. Try another name or category.',
    'Brak informacji o modach. Uruchom grę przynajmniej raz.': 'No mod information. Launch the game at least once.',
    'Shadery działają tylko z modem Iris. Zainstalować też Iris?': 'Shaders only work with the Iris mod. Install Iris too?',
    'Mody tylko dla Ciebie, np. minimapa, zoom albo lepsze dźwięki. Mody oznaczone „wymaga serwera” muszą być też na serwerze. Bez tego możesz nie wejść do gry.': 'Mods just for you, e.g. a minimap, zoom or better sounds. Mods marked “requires server” must also be on the server. Otherwise you may not be able to join.',
    'Shadery zmieniają oświetlenie, cienie i wodę. Potrzebują moda Iris. Launcher zaproponuje go przy pierwszym shaderze. Włączasz je w grze: Opcje → Ustawienia grafiki → Paczki shaderów.': 'Shaders change lighting, shadows and water. They need the Iris mod. The launcher will offer it with your first shader. Turn them on in game: Options → Video Settings → Shader Packs.',
    'Paczki tekstur zmieniają wygląd bloków, przedmiotów i interfejsu. Włączasz je w grze: Opcje → Paczki zasobów.': 'Resource packs change how blocks, items and the interface look. Turn them on in game: Options → Resource Packs.',
    'Wszystkie mody, które masz w grze. Mody z kłódką dodała administracja serwera. Są potrzebne do gry i nie da się ich usunąć. Swoje mody możesz wyłączać i usuwać.': 'All mods in your game. Mods with a padlock were added by the server admins. They are required and cannot be removed. You can disable and remove your own mods.',
    'Wydajność': 'Performance', 'Przydatne': 'Utility', 'Dekoracje': 'Decoration', 'Wyposażenie': 'Equipment', 'Technologia': 'Technology',
    'Magia': 'Magic', 'Przygoda': 'Adventure', 'Świat': 'World', 'Moby': 'Mobs', 'Jedzenie': 'Food', 'Dźwięki': 'Sounds', 'Biblioteki': 'Libraries',
    'Kreskówkowe': 'Cartoon', 'Półrealistyczne': 'Semi-realistic', 'Realistyczne': 'Realistic', 'Bardzo słaby PC': 'Very weak PC', 'Słaby PC': 'Weak PC', 'Średni PC': 'Mid-range PC', 'Mocny PC': 'Powerful PC',
    // uzupełnienia (Moje mody, wydarzenia, gracze, ustawienia)
    'Sprawdzanie paczki...': 'Checking the pack...', 'Synchronizacja modów...': 'Syncing mods...', 'Pobieranie Javy': 'Downloading Java',
    'Logowanie...': 'Logging in...', 'Uruchamianie gry...': 'Launching the game...', 'Anulowano': 'Cancelled', 'Naprawa zakończona': 'Repair finished',
    'Przenoszenie plików gry...': 'Moving game files...', 'Anulowanie… (kończę bieżący krok)': 'Cancelling… (finishing the current step)',
    'z paczki serwera': 'from the server pack', 'z dodatków': 'from add-ons', 'Przechowywanie': 'Storage', 'Przechowywane': 'Storage', 'Jak w grze': 'Vanilla-like', 'Proste': 'Simple', 'Tematyczne': 'Themed', 'Interfejs': 'Interface', 'Czcionki': 'Fonts',
    'Interfejs i czcionki': 'Interface and fonts', 'Fantasy': 'Fantasy', 'Nie masz jeszcze paczek tekstur.': "You don't have any resource packs yet.", 'Twoje paczki tekstur': 'Your resource packs',
    'Twoje shadery': 'Your shaders', 'Zainstalowane mody': 'Installed mods', 'Paczki zasobów': 'Resource packs',
    'Ostatnie nowości': 'Latest news', 'Brak wydarzeń': 'No events', 'Zapisano': 'Saved',
    'Napraw pliki gry': 'Repair game files', 'Pamięć dla gry': 'Memory for the game',
    'Nikogo nie ma, bądź pierwszy!': 'Nobody is online, be the first!', 'Wymaga serwera': 'Requires server', 'wymaga serwera': 'requires server',
    'Tylko klient': 'Client only', 'Aktualizacja': 'Update', 'Aktualne': 'Up to date', 'Sprawdzam…': 'Checking…', 'Szukam…': 'Searching…',
    'Wczytywanie…': 'Loading…', 'Pobieranie…': 'Downloading…', 'Usuwanie…': 'Removing…', 'Gotowe': 'Done',
    // skin
    'Skin': 'Skin', 'Peleryna': 'Cape', 'Zapisane skiny': 'Saved skins', 'Dodaj skina': 'Add skin', 'Załóż skina': 'Wear skin', 'Usuń skina': 'Delete skin',
    'Edycja skina': 'Editing skin', 'Tekstura': 'Texture', 'Zmień teksturę': 'Replace texture', 'Rodzaj rąk': 'Arm style', 'Zapisz skina': 'Save skin',
    'Dodano skina. Kliknij go, żeby założyć': 'Skin added. Click it to wear it', 'Ten skin jest już zapisany': 'This skin is already saved',
    'Nie masz jeszcze zapisanych skinów.': 'You have no saved skins yet.', 'Usunąć tego skina z zapisanych?': 'Delete this skin from your saved skins?', 'Szeroki': 'Wide', 'Smukły': 'Slim',
    'Zapisano skina': 'Skin saved', 'Zapisano pelerynę': 'Cape saved', 'Zapisano skina i pelerynę': 'Skin and cape saved',
    'Przeciągnij, aby obrócić': 'Drag to rotate',
    'Anuluj': 'Cancel', 'Tak': 'Yes', 'Przywróć': 'Restore', 'Usunąć motyw': 'Delete theme', 'Podgląd 2D (3D niedostępne)': '2D preview (3D unavailable)',
    'Sprawdzam, czy coś się zmieniło…': 'Checking for changes…',
    'Zapisywanie skina…': 'Saving skin…',
    'Mojang ogranicza częste zmiany. Zapiszę to za chwilę': 'Mojang limits frequent changes. This will be saved shortly', 'Za dużo zmian naraz. Odczekaj chwilę i spróbuj ponownie.': 'Too many changes at once. Wait a moment and try again.',
    '✔ Skin gotowy, komenda jest już w schowku. W grze na serwerze:': '✔ Skin ready, the command is in your clipboard. In game on the server:',
    'Ostatnia komenda skina. Żeby ustawić go na serwerze:': 'Last skin command. To set it on the server:', 'naciśnij T (czat)': 'press T (chat)',
    '📋 Kopiuj komendę': '📋 Copy command', '✔ Skopiowano': '✔ Copied',
    // ustawienia
    'Alokacja RAM': 'RAM allocation', 'Dla gry:': 'For the game:', 'Tryb wyświetlania gry': 'Game display mode', 'Okno': 'Window', 'Pełny ekran': 'Fullscreen',
    'Szerokość': 'Width', 'Wysokość': 'Height', 'Rozmiar interfejsu': 'Interface size', 'Automatycznie (dopasowany do monitora)': 'Automatic (fits your monitor)',
    'Skróty: Ctrl + / Ctrl − powiększa i pomniejsza, Ctrl 0 wraca do automatycznego.': 'Shortcuts: Ctrl + / Ctrl − zoom in and out, Ctrl 0 goes back to automatic.',
    'Po uruchomieniu gry': 'After the game starts', 'Zminimalizuj launcher': 'Minimize the launcher', 'Zostaw launcher otwarty': 'Keep the launcher open',
    'Wygląd launchera': 'Launcher appearance', 'Animacje': 'Animations', 'Płynne przejścia między stronami. Wyłącz na słabszym komputerze.': 'Smooth transitions between pages. Turn off on a slower computer.',
    'Discord': 'Discord', 'Discord Rich Presence': 'Discord Rich Presence', 'Pokazuj na Discordzie, że korzystasz z launchera.': 'Show on Discord that you are using the launcher.',
    'Przycisk „Dołącz do Discorda” w statusie': '“Join Discord” button in your status',
    'Inni zobaczą pod Twoim statusem przycisk z zaproszeniem na nasz serwer Discord.': 'Others will see a button with an invite to our Discord server under your status.',
    'Konta': 'Accounts', '+ Dodaj konto': '+ Add account', 'Usuń': 'Remove', 'Usuń konto z launchera': 'Remove the account from the launcher', 'Użyj': 'Use', 'aktywne': 'active',
    'Folder instalacji': 'Install folder', 'Zmień…': 'Change…', 'Nowy folder:': 'New folder:', 'Przenieś obecne pliki gry (mody, Javę, światy, ustawienia)': 'Move current game files (mods, Java, worlds, settings)',
    'Zastosuj': 'Apply', 'Przywróć domyślny folder': 'Restore default folder', 'Naprawa i aktualizacje': 'Repair and updates', '🔧 Napraw instalację': '🔧 Repair installation',
    'Sprawdź aktualizacje launchera': 'Check for launcher updates',
    'Naprawa pobiera od nowa Javę, silnik gry (np. NeoForge) i biblioteki oraz sprawdza wszystkie mody. Światy i ustawienia zostają.': 'Repair downloads Java, the game engine (e.g. NeoForge) and libraries again and checks all mods. Worlds and settings stay.',
    'Zaawansowane': 'Advanced', 'Dodatkowe argumenty Javy (oddzielone spacją)': 'Extra Java arguments (separated by spaces)', 'np. -XX:+UseZGC': 'e.g. -XX:+UseZGC',
    'Zapisz': 'Save', '✔ Zapisano': '✔ Saved', 
    // teksty ze wstawkami: „{}” to dowolny fragment (też jest tłumaczony, jeśli go znamy)
    // interfejs
    'Usuń motyw {}': 'Delete theme {}', '{}: paleta': '{}: palette', '{}: jasność': '{}: brightness', 'Ocean': 'Ocean',
    'Logowanie nieudane: {}': 'Login failed: {}', 'BŁĄD: {}': 'ERROR: {}', 'Błąd: {}': 'Error: {}', 'Błąd startu: {}': 'Startup error: {}',
    'Jeśli konto istnieje, wysłaliśmy link na podany adres': "If the account exists, we've sent a link to its e-mail", 'Szukaj…': 'Search…', 'GRAJ': 'PLAY',
    'W tle: {}, {}% ({} z {})': 'In the background: {}, {}% ({} of {})', 'W tle: {}, {}% ({})': 'In the background: {}, {}% ({})',
    'Pobieranie w tle: {}, {}% ({} z {}). Możesz w tym czasie grać.': 'Downloading in the background: {}, {}% ({} of {}). You can play in the meantime.',
    'Pobieranie w tle: {}, {}% ({}). Możesz w tym czasie grać.': 'Downloading in the background: {}, {}% ({}). You can play in the meantime.',
    'Folder gry: {}': 'Game folder: {}', 'zablokowany przez administrację': 'blocked by the admins', 'zablokowany przez administrację: {}': 'blocked by the admins: {}',
    'wymagany przez: {}': 'required by: {}', '{} · wymagany przez: {}': '{} · required by: {}', 'dodatek: {}': 'add-on: {}', 'tylko serwer': 'server only', 'paczki tekstur': 'resource packs', 'zablokowany': 'blocked',
    'Odinstalowano: {}': 'Uninstalled: {}', 'Zainstalowano: {}': 'Installed: {}', '{} jest potrzebny dla: {}. Odinstalować mimo to?': '{} is needed by: {}. Uninstall anyway?',
    '{} działa tylko na serwerze. U Ciebie nic nie zmieni. Zainstalować mimo to?': '{} works only on the server. It will not change anything for you. Install anyway?',
    '{} musi być też na serwerze. Bez tego możesz nie wejść na serwer (wtedy użyj „Uruchom bez moich modów”). Zainstalować mimo to?': '{} must also be on the server. Otherwise you may not be able to join (then use “Launch without my mods”). Install anyway?',
    'Dodano: {}. Uwaga: mody spoza Modrinth nie są sprawdzane. Jeśli gra się wysypie, wyłącz je.': 'Added: {}. Note: mods from outside Modrinth are not checked. If the game crashes, disable them.',
    'Zamknij (Esc)': 'Close (Esc)', 'Usunąć motyw „{}”?': 'Delete theme “{}”?',
    // palety i motywy
    'Nocny bursztyn': 'Night amber', 'Fiolet': 'Violet', 'Fiolet i złoto': 'Violet and gold', 'Zachód słońca': 'Sunset', 'Lawenda i cytryna': 'Lavender and lemon', 'Ametyst i brzoskwinia': 'Amethyst and peach',
    'Tekst na przycisku „Graj” będzie słabo czytelny. Wybierz jaśniejszy albo ciemniejszy akcent.': 'Text on the “Play” button will be hard to read. Pick a lighter or darker accent.',
    'Akcent słabo odróżnia się od kafelków. Linki i aktywne ikonki będą mało widoczne.': 'The accent is too close to the tiles. Links and active icons will be hard to see.',
    'Tekst na kafelkach będzie słabo czytelny. Kafelki są za jasne albo za podobne do tekstu.': 'Text on the tiles will be hard to read. The tiles are too light or too close to the text.',
    'Kafelki prawie nie odróżniają się od tła.': 'The tiles are barely distinguishable from the background.',
    'Jezioro w świetle księżyca i chatka z latarniami': 'A moonlit lake and a cabin with lanterns', 'Zatopiona świątynia, wieloryby i smugi światła': 'A sunken temple, whales and rays of light',
    'Leśne jezioro w porannym słońcu': 'A forest lake in the morning sun', 'Kwitnące wiśnie i brama torii nad wodą': 'Cherry blossoms and a torii gate over the water',
    'Rzeki lawy spływające do jeziora': 'Rivers of lava flowing into a lake', 'Dysk akrecyjny i latające wyspy': 'An accretion disk and floating islands',
    'Zorza nad ośnieżonym lasem i zamarzniętym jeziorem': 'Northern lights over a snowy forest and a frozen lake', 'Piramida i oaza o zachodzie słońca': 'A pyramid and an oasis at sunset',
    // konta (launcher i panel)
    'Błąd serwera logowania ({}).': 'Login server error ({}).', 'Błąd serwera logowania (pusta odpowiedź).': 'Login server error (empty response).',
    'Logowanie kontem serwera jest niedostępne w tej wersji.': 'Server account login is not available in this version.', 'Nie ma takiego konta.': 'There is no such account.', 'Najpierw dodaj konto.': 'Add an account first.',
    'Zmiana e-maila działa tylko dla konta serwera (logowanie nickiem i hasłem).': 'Changing the e-mail works only for a server account (nickname and password login).',
    'Sesja konta Microsoft wygasła. Usuń konto {} i dodaj je ponownie. ({})': 'The Microsoft account session has expired. Remove the account {} and add it again. ({})', 'nie można odczytać zapisanego tokenu': 'cannot read the saved token',
    'Nie udało się połączyć z kontem Microsoft. Spróbuj ponownie za chwilę. ({})': 'Could not connect to the Microsoft account. Try again in a moment. ({})', 'Sesja wygasła. Usuń konto i dodaj je ponownie.': 'Session expired. Remove the account and add it again.',
    'okno logowania jest już otwarte.': 'the login window is already open.', 'zamknięto okno logowania.': 'the login window was closed.', 'anulowano logowanie.': 'login was cancelled.',
    'to konto Microsoft nie ma profilu Xbox. Załóż go na xbox.com.': 'this Microsoft account has no Xbox profile. Create one at xbox.com.', 'Xbox Live nie działa w kraju tego konta.': "Xbox Live is not available in this account's country.",
    'konto wymaga potwierdzenia wieku na stronie Xbox.': 'the account requires age verification on the Xbox website.', 'konto dziecka musi zostać dodane do rodziny Microsoft przez dorosłego.': 'a child account must be added to a Microsoft family by an adult.',
    '{}: kod Xbox {}': '{}: Xbox code {}', '{}: HTTP {}': '{}: HTTP {}', 'Logowanie do Minecrafta': 'Minecraft login', 'Logowanie do Minecrafta: pusta odpowiedź': 'Minecraft login: empty response',
    'to konto nie ma Minecrafta (brak profilu).': 'this account does not own Minecraft (no profile).', 'To konto nie ma Minecrafta (brak profilu).': 'This account does not own Minecraft (no profile).', 'Profil Minecrafta: HTTP {}': 'Minecraft profile: HTTP {}',
    'Zaktualizuj launcher, żeby założyć konto. Rejestrację potwierdza się teraz kodem z maila.': 'Update the launcher to create an account. Sign-up is now confirmed with a code sent by e-mail.',
    'Ten nick należy do gracza z kontem premium. Zaloguj się przez Microsoft albo wybierz inny nick.': 'This nickname belongs to a player with a premium account. Log in with Microsoft or choose another nickname.',
    'Z tego komputera założono już konto. Zaloguj się na nie. Jeśli potrzebujesz kolejnego, napisz do administratora.': 'An account has already been created from this computer. Log in to it. If you need another one, contact an admin.',
    'Nie udało się wysłać maila z kodem. Sprawdź adres e-mail albo spróbuj ponownie później.': "Couldn't send the e-mail with the code. Check the address or try again later.",
    'Ten kod już nie działa. Wyślij nowy.': 'This code no longer works. Send a new one.', 'Za dużo błędnych prób. Wyślij nowy kod.': 'Too many wrong attempts. Send a new code.', 'Błędny kod. Przepisz go z najnowszego maila.': 'Wrong code. Copy it from the latest e-mail.',
    'Brak tokenu.': 'Missing token.', 'Nie udało się potwierdzić konta Microsoft.': 'Could not verify the Microsoft account.', 'Nie udało się potwierdzić konta Microsoft ({}).': 'Could not verify the Microsoft account ({}).',
    'Nie ma takiej funkcji.': 'There is no such function.', 'Niepoprawny JSON.': 'Invalid JSON.', 'Tylko POST.': 'POST only.', 'Za duże dane.': 'The request is too large.', 'Błąd serwera': 'Server error',
    // starsze brzmienia z panelu (do czasu wgrania nowego na serwer)
    'Z tego komputera założono już konto. Zaloguj się na nie – jeśli potrzebujesz kolejnego, napisz do administratora.': 'An account has already been created from this computer. Log in to it. If you need another one, contact an admin.',
    'Sesja wygasła – zaloguj się ponownie.': 'Session expired. Please log in again.', 'Za dużo prób – spróbuj ponownie za kilka minut.': 'Too many attempts. Try again in a few minutes.',
    'Ten skin został usunięty przez administratora – wybierz innego.': 'This skin was removed by an admin. Choose another one.',
    // skiny
    'Ten skin został usunięty przez administratora. Wybierz innego.': 'This skin was removed by an admin. Choose another one.', 'Ten gracz nie ma skina.': 'This player has no skin.',
    'To nie jest plik PNG.': 'This is not a PNG file.', 'Skin jest za duży (maks. {} KB).': 'The skin is too big (max {} KB).', 'Skin musi mieć 64×64 albo 64×32 piksele.': 'The skin must be 64×64 or 64×32 pixels.',
    'Skin musi mieć 64×64 albo 64×32 piksele (ten ma {}×{}).': 'The skin must be 64×64 or 64×32 pixels (this one is {}×{}).', 'Plik jest za duży (maks. 1 MB).': 'The file is too big (max 1 MB).',
    'Zmiana skina w launcherze działa na razie tylko dla kont Microsoft (premium).': 'Changing the skin in the launcher currently works only for Microsoft (premium) accounts.',
    'Zapisane skiny: {}': 'Saved skins: {}', 'Skin na serwerze: {}': 'Skin on the server: {}', 'Konto premium zalogowane w tle, skin gotowy ({} s).': 'Premium account logged in in the background, skin ready ({} s).',
    'Obecny skin został zapisany na serwerze. W grze pokaże się bez komendy.': 'The current skin was saved on the server. It will show in game without a command.', 'Najpierw wybierz plik skina.': 'Choose a skin file first.',
    'Serwer nie przyjął skina. Spróbuj ponownie później.': 'The server did not accept the skin. Try again later.', 'Skin zapisany na serwerze. W grze pokaże się po wejściu na serwer.': 'Skin saved on the server. It will show in game after you join the server.',
    'Skin gotowy. Komenda skopiowana do schowka: {}': 'Skin ready. Command copied to the clipboard: {}', 'Ustawiono nowego skina ({}).': 'New skin set ({}).', 'model smukły': 'slim model', 'model klasyczny': 'classic model',
    'Najpierw ustaw skina.': 'Set a skin first.', 'Założono pelerynę.': 'Cape put on.', 'Schowano pelerynę.': 'Cape hidden.', 'Przywracanie domyślnego skina. Komenda /skin clear skopiowana do schowka.': 'Restoring the default skin. The command /skin clear was copied to the clipboard.',
    'Przywrócono domyślnego skina.': 'Default skin restored.', 'Nie udało się pobrać profilu': 'Could not download the profile', 'za duży plik': 'file too big', 'Nie udało się pobrać skina ({})': 'Could not download the skin ({})',
    'Nie udało się ustawić skina': 'Could not set the skin', 'Nie udało się przywrócić domyślnego skina': 'Could not restore the default skin', 'Nie udało się założyć peleryny': 'Could not put on the cape', 'Nie udało się schować peleryny': 'Could not hide the cape',
    'Brak klucza MineSkin w tej wersji launchera.': 'This launcher version has no MineSkin key.', 'Brak połączenia z MineSkin ({}).': 'Cannot connect to MineSkin ({}).', 'MineSkin: za dużo skinów naraz. Spróbuj za minutę.': 'MineSkin: too many skins at once. Try again in a minute.',
    'MineSkin odrzucił klucz API. Trzeba go zaktualizować w launcherze.': 'MineSkin rejected the API key. It has to be updated in the launcher.', 'MineSkin nie zwrócił adresu skina.': 'MineSkin did not return a skin address.',
    'Nie udało się odczytać pliku PNG.': 'Could not read the PNG file.', 'Nie ma takiego skina.': 'There is no such skin.',
    // uruchamianie, naprawa, folder gry
    'Paczka: wersja {}': 'Pack: version {}', 'Uruchamianie anulowane.': 'Launch cancelled.', 'Lista serwerów: ustawiono „{}” ({}:{}).': 'Server list: set “{}” ({}:{}).', 'Lista serwerów: {}': 'Server list: {}', 'Moje mody: {}': 'My mods: {}',
    'Potwierdzono konto na serwerze logowania: {}': 'Account confirmed on the login server: {}', 'Uwaga: nie udało się potwierdzić konta na serwerze logowania ({}). Jeśli serwer wymaga logowania, może Cię nie wpuścić.': 'Note: could not confirm the account on the login server ({}). If the server requires login, it may not let you in.',
    'pełny ekran': 'fullscreen', 'RAM: {}-{} GB, okno: {}': 'RAM: {}-{} GB, window: {}', 'Argumenty: {}': 'Arguments: {}', 'Gra zamknięta (kod {}).': 'Game closed (code {}).', 'nieznany': 'unknown', 'Poczekaj, aż gra zostanie zamknięta.': 'Wait until the game is closed.',
    'Naprawa: usuwanie Javy, silnika i bibliotek (światy, ustawienia i zasoby zostają)...': 'Repair: removing Java, the engine and libraries (worlds, settings and assets stay)...', 'Nie udało się usunąć folderu {}: {}': 'Could not remove the folder {}: {}', 'Naprawa zakończona. Możesz grać.': 'Repair finished. You can play.',
    'Nie wybrano folderu.': 'No folder selected.', 'Nowy folder nie może być wewnątrz starego (ani odwrotnie).': 'The new folder cannot be inside the old one (or the other way round).', 'Wybierz folder poza folderem instalacji launchera.': "Choose a folder outside the launcher's installation folder.",
    'Aby przenieść pliki, wybierz pusty folder.': 'To move the files, choose an empty folder.', 'Przenoszenie {} → {} (może potrwać kilka minut)...': 'Moving {} → {} (may take a few minutes)...',
    'Nie udało się usunąć całego starego folderu ({}). Możesz go skasować ręcznie.': 'Could not remove the whole old folder ({}). You can delete it manually.', 'Pliki przeniesione.': 'Files moved.', 'Nie można odczytać pliku.': 'Cannot read the file.', 'Nieznane polecenie: {}': 'Unknown command: {}',
    'Nie udało się skopiować do schowka: {}': 'Could not copy to the clipboard: {}', 'Anulowano.': 'Cancelled.', 'Brak dostępu.': 'Access denied.', 'Maksymalny RAM musi wynosić co najmniej 2 GB.': 'Maximum RAM must be at least 2 GB.',
    'Maksymalny RAM może wynosić najwyżej {} GB (zostaw trochę dla systemu).': 'Maximum RAM can be at most {} GB (leave some for the system).', 'Minimalna rozdzielczość okna to 640×480.': 'The minimum window resolution is 640×480.',
    'Nie udało się wczytać: {}.': 'Could not load: {}.', 'obrazek': 'image', 'tło launchera': 'launcher background', 'tło motywu': 'theme background', '{}: za duży plik': '{}: file too big', '{}: plik nie zgadza się z sumą kontrolną': '{}: the file does not match its checksum', 'Pusty plik.': 'Empty file.',
    'Skiny z launchera nie będą widoczne w grze: {}': 'Launcher skins will not be visible in game: {}', 'Nie udało się uruchomić gry: {}': 'Could not launch the game: {}',
    // pobieranie silnika, Javy i paczki
    'HTTP {} przy pobieraniu {}': 'HTTP {} while downloading {}', 'Niepełny plik {} ({}/{} B)': 'Incomplete file {} ({}/{} B)', 'Zły hash pliku {} (oczekiwano {}, jest {})': 'Wrong hash of file {} (expected {}, got {})',
    'Nie można pobrać listy wersji Minecrafta: {}': 'Cannot download the Minecraft version list: {}', 'Nie ma wersji Minecrafta {}.': 'There is no Minecraft version {}.', 'Nie można pobrać opisu wersji Minecrafta: {}': 'Cannot download the Minecraft version description: {}',
    'Zła nazwa biblioteki: {}': 'Bad library name: {}', 'Uszkodzony plik wersji silnika. Użyj „Napraw instalację”.': 'Damaged engine version file. Use “Repair installation”.', 'Brakuje pliku silnika {}. Użyj „Napraw instalację”.': 'Engine file {} is missing. Use “Repair installation”.',
    'Uszkodzona lista zasobów Minecrafta. Spróbuj ponownie.': 'Damaged Minecraft asset list. Try again.', 'Zła suma zasobu {}': 'Bad checksum of asset {}', 'Plik wersji nie ma klasy głównej.': 'The version file has no main class.',
    'Rozpakowywanie Javy...': 'Unpacking Java...', 'Nie udało się rozpakować Javy: {}': 'Could not unpack Java: {}', 'Java po rozpakowaniu jest niekompletna. Spróbuj ponownie.': 'Java is incomplete after unpacking. Try again.', 'Pobieranie Javy {}...': 'Downloading Java {}...', 'Java {} gotowa.': 'Java {} ready.',
    'Minecraft (bez modów)': 'Minecraft (no mods)', 'Instalowanie NeoForge (pierwsze uruchomienie może potrwać kilka minut)...': 'Installing NeoForge (the first launch may take a few minutes)...', 'Instalacja NeoForge nie powiodła się. Zobacz log.': 'NeoForge installation failed. See the log.',
    'Brak połączenia z serwerem Fabric ({}).': 'Cannot connect to the Fabric server ({}).', 'Fabric {} nie istnieje dla Minecraft {}. Sprawdź "loader.version" w pack.json.': 'Fabric {} does not exist for Minecraft {}. Check "loader.version" in pack.json.',
    'Serwer Fabric odpowiedział HTTP {}.': 'The Fabric server answered HTTP {}.', 'Serwer Fabric zwrócił niepoprawny profil wersji.': 'The Fabric server returned an invalid version profile.', 'Fabric gotowy ({}).': 'Fabric ready ({}).',
    'pack.json: brak albo zła wersja "minecraft".': 'pack.json: missing or wrong "minecraft" version.', 'Silnik: Minecraft {} (bez modów)': 'Engine: Minecraft {} (no mods)', 'pack.json: brak "loader.version" dla {}.': 'pack.json: missing "loader.version" for {}.',
    'Nieobsługiwany silnik {}. Obsługiwane: vanilla, fabric, neoforge.': 'Unsupported engine {}. Supported: vanilla, fabric, neoforge.', 'niepoprawna odpowiedź': 'invalid response', 'Nie można pobrać listy modów: {}': 'Cannot download the mod list: {}',
    'Nie udało się pobrać manifestu ({}). Używam zapisanej wersji.': 'Could not download the manifest ({}). Using the saved version.', 'Motyw': 'Theme', 'Błędny wpis w manifeście: {}': 'Bad manifest entry: {}', 'Niedozwolona ścieżka w manifeście: {}': 'Path not allowed in the manifest: {}',
    'Wyłączony dodatek „{}”: usunięto {}': 'Disabled add-on “{}”: removed {}', 'Usunięto: {}': 'Removed: {}', 'Zaktualizowano {} plików.': 'Files updated: {}.', 'Paczka jest aktualna.': 'The pack is up to date.',
    '„{}”: Twoje dotychczasowe dane zapisano jako {}': '“{}”: your previous data was saved as {}', '„{}”: wgrano {}': '“{}”: installed {}', 'Wyłączony dodatek „{}”: przerwano pobieranie': 'Disabled add-on “{}”: download stopped',
    'Za mało miejsca na dysku na „{}”: potrzeba {} GB, wolne {} GB.': 'Not enough disk space for “{}”: {} GB needed, {} GB free.', 'Serwer odrzucił wznowienie. Spróbuję od początku.': 'The server refused to resume. Trying from the start.',
    'Niepełny plik ({}/{} B). Dokończę przy następnym uruchomieniu.': 'Incomplete file ({}/{} B). It will be finished at the next launch.', 'Uszkodzony plik {}. Pobiorę go od nowa.': 'Damaged file {}. Downloading it again.', '„{}”: pobieranie w tle {}...': '“{}”: downloading in the background {}...',
    '„{}”: pobrano. Zostanie wgrane przy następnym uruchomieniu gry.': '“{}”: downloaded. It will be installed the next time the game starts.', '„{}”: przerwane połączenie, wznawiam…': '“{}”: connection lost, resuming…', '„{}”: {}': '“{}”: {}',
    // status serwera i Discord
    'Serwer nie odpowiada': 'The server is not responding', 'Niepoprawna odpowiedź serwera: {}': 'Invalid server response: {}', 'za długa': 'too long', 'Zbyt długi VarInt': 'VarInt too long', 'Przekroczono czas oczekiwania': 'Timed out', 'Query nie odpowiada': 'Query is not responding', 'Zła odpowiedź Query': 'Bad Query response', 'brak adresu IPv4': 'no IPv4 address',
    'Discord zamknął połączenie statusu ({}).': 'Discord closed the status connection ({}).', 'bez powodu': 'no reason given', 'Discord odrzucił status: {}': 'Discord rejected the status: {}', 'nieznany błąd': 'unknown error',
    // moje mody (Rust)
    'Plik jest za duży.': 'The file is too big.', 'Pobieranie: {}': 'Download: {}', '{} jest zablokowany przez administrację serwera.': '{} is blocked by the server admins.', '{} jest zablokowany przez administrację serwera ({}).': '{} is blocked by the server admins ({}).',
    'Ten mod jest już w paczce serwera, nie trzeba go dodawać.': 'This mod is already in the server pack, no need to add it.', '(nie udało się dodać wymaganego moda: {})': '(could not add the required mod: {})', '(nieoznaczona dla MC {})': '(not marked for MC {})', '{} (nieoznaczona dla MC {})': '{} (not marked for MC {})',
    '{} nie ma wersji na Minecraft {}.': '{} has no version for Minecraft {}.', 'Modrinth nie podał pliku.': 'Modrinth did not provide a file.', 'Uszkodzony plik {}. Spróbuj jeszcze raz.': 'Damaged file {}. Try again.', 'Uszkodzony plik {}.': 'Damaged file {}.',
    'Wybierz plik .jar (mod) albo .zip (shader / paczka tekstur).': 'Choose a .jar file (mod) or a .zip file (shader / resource pack).', 'Plik jest za duży (maks. {} MB).': 'The file is too big (max {} MB).', 'To nie wygląda na mod do Minecrafta (brak opisu moda w pliku).': 'This does not look like a Minecraft mod (no mod description in the file).',
    'To mod dla {}, a serwer używa {}.': 'This mod is for {}, but the server uses {}.', 'To nie jest poprawny plik .zip.': 'This is not a valid .zip file.', 'To nie jest plik .jar (zip).': 'This is not a .jar (zip) file.', 'Ten .zip nie wygląda ani na shader, ani na paczkę tekstur.': 'This .zip looks like neither a shader nor a resource pack.',
    'To jest już na liście.': 'This is already on the list.', 'Nie ma takiej pozycji.': 'There is no such item.', 'Niedozwolony adres aktualizacji.': 'Update address not allowed.', 'Najpierw uruchom launcher z internetem, żeby pobrać informacje o paczce.': 'Start the launcher with an internet connection first to download the pack information.',
    'Serwer działa bez modów (vanilla). Własnych modów nie da się dodać.': 'The server runs without mods (vanilla). You cannot add your own mods.', 'Zamknij grę, zanim zmienisz mody.': 'Close the game before changing mods.',
    'Poczekaj, aż gra się uruchomi.': 'Wait until the game has started.', 'Gra jest włączona. Zmiany zadziałają po jej ponownym uruchomieniu.': 'The game is running. Changes will take effect after you restart it.',
    'Moje mody: „{}” jest zablokowany przez administrację, pomijam.': 'My mods: “{}” is blocked by the admins, skipping.', 'Moje mody: „{}” jest już w paczce serwera, używam wersji z paczki.': 'My mods: “{}” is already in the server pack, using the pack version.',
    'Uruchamiam bez Twoich modów.': 'Launching without your mods.', 'Moje mody: {} włączonych.': 'My mods: {} enabled.',
    // aktualizacje launchera (Rust)
    'W wydaniu brak pliku dla tej wersji launchera.': 'The release has no file for this launcher version.', 'W wydaniu brak sumy kontrolnej.': 'The release has no checksum.', 'Nie udało się uruchomić aktualizacji: {}': 'Could not start the update: {}', 'Nie udało się podmienić pliku launchera: {}': 'Could not replace the launcher file: {}',
  };
  // „{}” w kluczu → wyrażenie; najpierw te z najdłuższym stałym tekstem, żeby ogólne nie przesłoniły dokładnych
  const TEMPLATES = Object.keys(EN).filter((k) => k.includes('{}')).sort((a, b) => b.replaceAll('{}', '').length - a.replaceAll('{}', '').length)
    .map((k) => [new RegExp(`^${k.split('{}').map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('([\\s\\S]*?)')}$`), EN[k].split('{}')]);
  const PATTERNS = [
    [/^Dostępna nowa wersja (\S+)\. Kliknij, aby pobrać$/, 'New version $1 available. Click to download'],
    [/^Wymagana aktualizacja do wersji (\S+)$/, 'Update to version $1 required'],
    [/^Pobieranie aktualizacji… (\d+)%$/, 'Downloading update… $1%'],
    [/^Pobieranie aktualizacji (\S*)… (\d+)%$/, (m, v, pct) => `Downloading update${v ? ` ${v}` : ''}… ${pct}%`],
    [/^Pobieranie wersji (\S*)…$/, (m, v) => `Downloading version${v ? ` ${v}` : ''}…`],
    [/^Wersja (\S+) pobrana do folderu Pobrane$/, 'Version $1 downloaded to Downloads'],
    [/^Wersja (\S+) pobrana do folderu Pobrane\. Ten folder nie pozwala na automatyczną podmianę, uruchom nowy plik ręcznie\.$/, 'Version $1 downloaded to Downloads. This folder does not allow automatic replacement, run the new file manually.'],
    [/^Błąd aktualizacji: (.*)$/, (m, e) => `Update error: ${tr(e) ?? e}`],
    [/^Serwer wymaga launchera w wersji (\S+) lub nowszej \(masz (\S+)\)\. Zaktualizuj launcher przyciskiem na górze okna albo ze strony serwera\.$/, 'The server requires launcher version $1 or newer (you have $2). Update the launcher with the button at the top of the window or from the server website.'],
    [/^Kliknij, aby uruchomić ponownie i zainstalować najnowszą wersję$/, 'Click to restart and install the latest version'],
    [/^Wersja (\S+) pobrana do folderu Pobrane\. Kliknij, aby pokazać plik$/, 'Version $1 downloaded to Downloads. Click to show the file'],
    [/^Dostępna wersja (\S+)\. Kliknij ikonę obok PL w górnym pasku\.$/, 'Version $1 available. Click the icon next to EN in the top bar.'],
    [/^Wersja (\S+) pobrana\. Kliknij zieloną ikonę obok PL w górnym pasku\.$/, 'Version $1 downloaded. Click the green icon next to EN in the top bar.'],
    [/^Wysłaliśmy 6-cyfrowy kod na adres (.+)\. Wpisz go w ciągu (\d+) minut\.$/, "We've sent a 6-digit code to $1. Enter it within $2 minutes."],
    [/^Wyślij kod ponownie \((\d+) s\)$/, 'Send the code again ($1 s)'],
    [/^Obecny: (.+)$/, 'Current: $1'],
    [/^Tło: (.+)$/, 'Background: $1'],
    [/^Wersja (\S+)$/, 'Version $1'],
    [/^(\d+) (gracz|gracze|graczy)$/, (m, n) => `${n} ${n === '1' ? 'player' : 'players'}`],
    [/^Dołącz do (\d+) osób na naszym Discordzie!$/, 'Join $1 people on our Discord!'],
    [/^Twój komputer ma (.+) GB RAM\.$/, 'Your computer has $1 GB of RAM.'],
    [/^Dostępna nowa wersja (\S+)$/, 'New version $1 available'],
    [/^Dostępna wersja (\S+)$/, 'Version $1 available'],
    [/^Wersja (\S+) gotowa$/, 'Version $1 ready'],
    [/^Wersja (\S+) pobrana – kliknij „Uruchom ponownie i zaktualizuj” na górze\.$/, 'Version $1 downloaded. Click “Restart and update” at the top.'],
    [/^Pokaż wszystkie \((\d+)\)$/, 'Show all ($1)'],
    [/^Wszystkie \((\d+)\)$/, 'All ($1)'],
    [/^Wyniki dla „(.*)”$/, 'Results for “$1”'],
    [/^Twoje mody \((\d+)\)$/, 'Your mods ($1)'],
    [/^Twoje shadery \((\d+)\)$/, 'Your shaders ($1)'],
    [/^Twoje paczki tekstur \((\d+)\)$/, 'Your resource packs ($1)'],
    [/^Zainstalowane mody \((\d+)\)$/, 'Installed mods ($1)'],
    [/^Z paczki serwera \((\d+)\)$/, 'From the server pack ($1)'],
    [/^Z dodatków \((\d+)\)$/, 'From add-ons ($1)'],
    [/^Popularne (mody|shadery|paczki tekstur) w Modrinth(.*)$/, (m, w, rest) => `Popular ${{ mody: 'mods', shadery: 'shaders', 'paczki tekstur': 'resource packs' }[w]} on Modrinth${rest.replace(/^ · (.+)$/, (x, c) => ` · ${tr(c) ?? c}`)}`],
    [/^Ten serwer wymaga launchera (\S+) lub nowszego\. Zaktualizuj launcher, żeby zagrać\.$/, 'This server requires launcher $1 or newer. Update the launcher to play.'],
    [/^Serwer jest offline(.*)\.$/, 'The server is offline$1.'],
    [/^i (\d+) (inny|innych)$/, 'and $1 more'],
    [/^Co nowego w wersji (\S+)$/, "What's new in version $1"],
    [/^(⬇ )?([\d,]+) (mln|tys\.)$/, (m, a, n, u) => `${a || ''}${n.replace(',', '.')}${u === 'mln' ? 'M' : 'K'}`],
    [/^Lista zmian$/, 'Changelog'],
    [/^Pobieranie:? (.+)$/, 'Downloading $1'],
    [/^Przygotowanie: (.+)$/, 'Preparing: $1'],
    [/^Launcher v(\S+(?: \(portable\))?) · (.+)$/, (m, v, rest) => `Launcher v${v} · ${tr(rest) ?? rest}`],
  ];
  const ATTRS = ['placeholder', 'title', 'aria-label', 'data-tip'];
  const SKIP = new Set(['SCRIPT', 'STYLE', 'PRE', 'CODE', 'TEXTAREA']);
  // treści od administracji i graczy (wydarzenia, lista zmian, nicki): zostają tak, jak je napisano
  const RAW = '#announcement, #changes-list li, .cl-card li, .cl-card > p, .nw-body h4, .nw-body p, .ev-card-body h3, .ev-card-body p, #ev-title, #ev-body, .ev-tag, #ev-tag, .player-card > span, #skin-name, #ban-reason, .cos-name';
  let lang = 'pl';
  let busy = false;
  const orig = new WeakMap(); // węzeł tekstowy → { pl, en }

  function tr(text) {
    const k = text.trim();
    if (!k) return null;
    let r = Object.hasOwn(EN, k) ? EN[k] : undefined;
    // ten sam komunikat z kropką na końcu (tak pisze je panel)
    if (r === undefined && k.endsWith('.') && Object.hasOwn(EN, k.slice(0, -1))) r = `${EN[k.slice(0, -1)]}.`;
    if (r === undefined) {
      for (const [re, parts] of TEMPLATES) {
        const m = re.exec(k);
        if (m) { r = parts.map((x, i) => (i ? (tr(m[i]) ?? m[i]) : '') + x).join(''); break; }
      }
    }
    if (r === undefined) {
      for (const [re, rep] of PATTERNS) { if (re.test(k)) { r = k.replace(re, rep); break; } }
    }
    return r === undefined ? null : text.replace(k, () => r);
  }
  function doText(n) {
    if (n.parentNode && (SKIP.has(n.parentNode.nodeName) || (n.parentNode.closest && n.parentNode.closest(RAW)))) return;
    const o = orig.get(n);
    if (lang === 'en') {
      if (o && n.nodeValue === o.en) return;
      const t = tr(n.nodeValue);
      if (t !== null) { orig.set(n, { pl: n.nodeValue, en: t }); n.nodeValue = t; }
    } else if (o && n.nodeValue === o.en) {
      n.nodeValue = o.pl;
      orig.delete(n);
    }
  }
  function doAttrs(e) {
    for (const a of ATTRS) {
      if (!e.hasAttribute || !e.hasAttribute(a)) continue;
      const key = `data-pl-${a}`;
      if (lang === 'en') {
        const cur = e.getAttribute(a);
        if (e.hasAttribute(key) && cur === e.getAttribute(`data-en-${a}`)) continue;
        const t = tr(cur);
        if (t !== null) { e.setAttribute(key, cur); e.setAttribute(`data-en-${a}`, t); e.setAttribute(a, t); }
      } else if (e.hasAttribute(key)) {
        if (e.getAttribute(a) === e.getAttribute(`data-en-${a}`)) e.setAttribute(a, e.getAttribute(key));
        e.removeAttribute(key); e.removeAttribute(`data-en-${a}`);
      }
    }
  }
  function walk(root) {
    if (root.nodeType === 3) { doText(root); return; }
    if (root.nodeType !== 1 || SKIP.has(root.nodeName)) return;
    doAttrs(root);
    const it = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    let n = it.nextNode();
    while (n) {
      if (n.nodeType === 3) doText(n); else if (!SKIP.has(n.nodeName)) doAttrs(n);
      n = it.nextNode();
    }
  }
  function run(fn) { busy = true; try { fn(); } finally { busy = false; } }
  const obs = new MutationObserver((list) => {
    if (busy || lang === 'pl') return;
    run(() => {
      for (const m of list) {
        if (m.type === 'characterData') doText(m.target);
        else if (m.type === 'attributes') doAttrs(m.target);
        else for (const n of m.addedNodes) walk(n);
      }
    });
  });
  function set(l) {
    lang = l === 'en' ? 'en' : 'pl';
    document.documentElement.lang = lang;
    run(() => walk(document.body));
    const b = document.getElementById('btn-lang');
    if (b) b.textContent = lang.toUpperCase();
  }
  window.I18N = { set, get: () => lang, tr: (t) => (lang === 'en' ? (tr(t) ?? t) : t) };
  // od razu (skrypt jest na końcu strony): teksty wstawione przed DOMContentLoaded zostawały po polsku
  obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
})();
