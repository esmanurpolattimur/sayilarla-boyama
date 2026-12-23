# NOTLAR

Talimat dosyasında olmayan ya da belirsiz kalan ayrıntılarda seçilen en basit çözümler ve test durumu.

## Çalıştırma

```
npm install
npm run dev            # http://localhost:5173 (yerel ağdan iPad ile de açılır: --host)
npm run build          # dist/ (PWA, service worker dahil)
npm test               # birim testleri (vitest): motor + sayfa üretim çekirdeği
npm run pages          # 8 örnek sayfayı tools/art/out/*.png'den yeniden üretir
```

Yeni sayfa: `npx tsx tools/make-page.ts girdi.png --id <id> --title "<başlık>" --colors 24 --min-area 180`

Sayfa üretim algoritması tek yerde: `src/pipeline/` (TypeScript). Komut satırı (`tools/make-page.ts`, görsel okuma/yazma `sharp`) ve uygulamadaki Web Worker aynı kodu çağırır. Eski Python aracı (`make_page.py`) kaldırıldı; aynı 8 girdide bölge ve renk sayıları birebir aynı çıktı. `tools/art/*.py` yalnızca örnek **girdi** görsellerini çizer (Pillow), üretim hattının parçası değildir; çıktıları repoda durduğu için `npm run pages` Python gerektirmez.

## Görseller

- Üç örnek sayfa (`tools/art/gen_samples.py`) bu projede kodla çizildi: Deniz Feneri (12 renk), Dağ Evi (24), Mercan Resifi (37). Referans videodaki çizim kullanılmadı, izlenmedi.
- Beş zor sayfa (`tools/art/gen_hard.py`, hepsi 37 renk, `--min-area 180`): Tatlı Diyarı, Cadı Kazanı, Ejderha Kalesi, Okuma Köşesi, Çiçek Bahçesi. Kullanıcının gönderdiği boyama sayfalarındaki konulardan esinlenildi, ama çizimler, yerleşim ve detaylar bu projede sıfırdan kodla çizildi; o görsellerden hiçbir şey kopyalanmadı. Sahneler 37 rengin hepsini kullansın diye her sayfaya renkli karolu bir çerçeve eklendi (önce sahnede eksik kalan renkler).
- Uygulama ikonu `tools/art/gen_icon.py` ile üretildi. Procreate adı, logosu veya ikonu yok.
- Yazı tipi: sistem yazı tipi (Inter yüklü değilse). Dosya gömülmedi.
- Sesler dosya değil, Web Audio ile anında sentezleniyor; lisans gerekmiyor.

## Kararlar (dosyada yoktu ya da belirsizdi)

| Konu | Seçim |
|---|---|
| Yumuşatma | Bilateral süzgeç, OpenCV tanımıyla (dairesel pencere d=9, renk farkı = kanal farkları toplamı, reflect101 kenar), sigmaColor=40, sigmaSpace=7 |
| K-means | Lab, 120 000 piksel örnek (Floyd, mulberry32 tohum 0), k-means++ ile 4 başlangıç, en düşük hata seçilir; durma: merkez kayması ≤ 1e-4 × varyans × k; atama en yakın merkez |
| İnce bölge ölçütü | "İç çember yarıçapı" = bölge içinde en yakın sınır pikseline (görsel kenarı dahil) uzaklığın en büyüğü |
| Küçük bölge birleştirme | Her turda küçük bölge, en uzun ortak sınırlı komşunun rengini alır; döngü olmasın diye yalnızca küçük olmayan ya da kendinden büyük komşuya katılır, zincirler köke izlenir |
| Uzaklık dönüşümü | Kesin Öklid (Felzenszwalb), görselin dışı sınır sayılır |
| Kontur yumuşatma | Sınır maskesi, Gauss σ=0,6 (7 tap); alfa = max(0,85·sınır, 1,6·bulanık) |
| Kayıt ve yeniden üretilen sayfa | Kayıtta bölge yapısının imzası (`pageSig`) tutulur. Sayfa yeniden üretilip imza değişirse boyama korunur, tekrar günlüğü sıfırlanır ve kullanıcıya söylenir (günlükteki bölge kimlikleri artık geçersiz) |
| Bölge kimlikleri | Satır sırasında ilk görüldüğü piksele göre 0'dan |
| Kontrol noktaları | Sınırdan ≥3 px uzak (aradaki boşluk ≥2 px) pikseller arasından, bölge kimliğiyle tohumlanmış rastgele 64 nokta |
| Renk sırası | LCh gruplarıyla: beyazlar → maviler (açıktan koyuya) → mor/pembe/bordo/kırmızı/turuncu/sarı → toprak → yeşil/petrol → koyu kahve → siyaha yakın/gri → lacivert → soluk tonlar (soluk mor, ten) |
| Kâğıt düzeni | Kâğıt genişliği = çizim + 2 × %12,5 kenar; yükseklik × 1,414. Palet kutusu 115 px, aralık 12 px (2400 px çizimde) |
| 12x yakınlaştırma | 12 ekran pikseli / çizim pikseli olarak yorumlandı (sığdırma ölçeğinin 12 katı değil) |
| Hızlı kıstırma | < 350 ms ve parmak arası mesafe başlangıcın < %60'ı |
| İki/üç parmak dokunuş | < 300 ms, hiçbir parmak 12 px'ten fazla oynamadan |
| Kalem kullanıldı bilgisi | Kalıcı ayar (`penUsed`); bir kez kalem görülünce tek parmak kaydırır |
| Kalem temastayken | Tüm dokunuşlar yok sayılır (avuç içi) |
| Doldurma opaklığı | Her zaman %100 (opaklık ayarı yalnızca fırçaya) |
| Damlalık | ~~Boya katmanındaki rengi beyaz üzerine bindirip en yakın palet rengini seçer~~ Kullanıcı isteğiyle kaldırıldı (2026-12-24): araç kavanozunda yalnız fırça ve silgi var |
| Geri alma sınırı | Bellek 150 MB'ı aşınca en eski adım silinir (en az 1 adım kalır). 50 adım ayrı sınır değil: tam sayfa doldurmalarda 50 adım iPad belleğini aşabilir |
| Yinele verisi | "Sonraki hâl" karoları ilk geri almada yakalanır; bellek sayımına dahil |
| CPU kopyası | Boya katmanının RGBA kopyası (`Surface`) tutulur; ilerleme ve geri alma buradan okur, GPU'dan her seferinde geri okuma yok |
| Sonraki boşluk | Seçili renkte kalan bölgelerden ekran merkezine en yakını; bölge ekranın ~%45'ini kaplayacak ölçek (en fazla 4x) |
| Bitişte tekrar | Tamamlanmış sayfa yeniden açılınca bitiş görünümü (çizgisiz) gösterilir; bir şey silinirse çizgiler geri gelir |
| Tekrar süresi | `clamp(işlem × 120 ms, 5 s, 10 s)` |
| Video biçimi | Sırayla: mp4 (avc1), mp4, webm vp9, webm vp8, webm |
| Küçük resim | Kayıtta 360 px; boyama + %60 çizgi (bitmişse çizgisiz) |
| Bozuk kayıt | Kullanıcıya diyalogla söylenir, sayfa boş açılır, ilk kayıtta eski kayıt üzerine yazılır |
| Service worker | `sw.js` derlemede sürüm ve dosya listesi gömülerek üretilir (`sw/sw.template.js`). Kabuk kurulumda, sayfa paketleri açıldıkça önbelleğe girer. Önbellek eşleşmesinde `ignoreVary` kullanılır (aksi hâlde `Vary: Origin` yüzünden çevrimdışı JS gelmiyordu) |
| Dokunma hedefleri | Tüm düğmeler ≥ 44 × 44 px |
| Mini palet ve sonraki boşluk düğmeleri | Üst çubukta (konumları dosyada belirtilmemişti) |
| **Fotoğraf (4A):** yumuşatma | Hazır sayfalarda bilateral, fotoğraflarda **domain transform** (Gastal & Oliveira, özyinelemeli, 3 tur). Bilateral 1697 px'de ~11 sn sürüyordu, bu ~0,6 sn. Ayrıntı a (0-100) → s = 1 − a/100; sigmaS = (12 + 36s) × uzun kenar / 1697, sigmaR = 0,12 + 0,33s. Varsayılan ayrıntı %50 |
| Fotoğraf: CLAHE | Lab'da yalnızca L, 8 × 8 karo, clipLimit 1,5 (OpenCV tanımı); a, b değişmez |
| Fotoğraf: palet ağırlığı | K-means örneklemesinde ağırlık 1 + min(C, 80)/20 (gri 1, çok doygun 5); atamada ağırlık yok. Önizleme ve tam sayfa aynı K-means ayarı: 60 000 örnek, 2 başlangıç, tohum 0 |
| Fotoğraf: ince bölge eşiği | Asıl sayfada 4 px; küçük kopyalarda (1697 px çalışma, 600 px önizleme) uzun kenarla orantılı küçülür (en az 1 px). Aksi hâlde önizlemede Zor, Orta'dan az bölge veriyordu |
| Fotoğraf: bölge sınırı | Sınır kontrolü çalışma kopyasında yapılır (min. alan ×1,3, en fazla 8 kez); son bölge sayısı tam boyda birleştirme sonrası biraz değişebilir |
| Fotoğraf: varsayılanlar | Zorluk Orta; yön fotoğrafın oranından (fark < %8 ise kare); başlık "Fotoğrafım · <gün ay>" (galeriden yeniden adlandırılır) |
| Fotoğraf: açılış | `<img>` ile çözülür (tarayıcı EXIF yönünü uygular), hemen uzun kenarı 2400 px'e küçültülür, özgün görüntü bırakılır. Kırpmada yakınlaştırma en fazla 8x |
| Fotoğraf: iptal | Worker `terminate()` edilir; sonuç hiçbir yere yazılmaz. Her iş yeni worker'da çalışır |
| Fotoğraf: worker | `?worker&inline` ile pakete gömülü (blob URL); fotoğraf işlenirken sunucudan dosya bile çekilmez, çevrimdışı da çalışır. Paket 63 → 100 kB |
| Kullanıcı sayfası kimliği | `u-` + zaman + rastgele; IndexedDB `userPages` deposu (sürüm 2). Silme, sayfayı ve boyama kaydını tek işlemde siler |
| Yatay/kare kâğıt | Kâğıt oranı çizimin yönüne uyar (yatayda yatay A4); çizim + palet sığmazsa kâğıt uzar. Dikey sayfaların düzeni değişmedi |
| Galeri | "Fotoğraflarım" (ilk kart Fotoğrafını boya, sonra en yeni önce kullanıcı sayfaları), ardından "Hazır sayfalar". Yatay/kare küçük resimler kırpılmadan sığar |
| Silgi (kullanıcı isteği, 2026-12-22) | Sol panelde "Silgi" yazılı büyük düğme (üst çubuktakiyle eşzamanlı). Silgi seçiliyken bölgeye 400 ms basılı tutmak bölgenin tamamını temizler; günlüğe `clear` işlemi yazılır, tekrar oynatma ve geri alma bunu destekler; boş bölgede geçmişe adım eklenmez |
| "Müze" arayüzü (kullanıcı isteği, 2026-12-24) | Kullanıcı artifact'taki D3 tasarımını seçti. Galeri müze salonu: çerçeveli sayfalar duvarda yatay dizilir (telefonda dikey), ilk sırada şövale "Fotoğrafını boya", en son boyanan bitmemiş sayfa "Devam et" levhasıyla büyük çerçevede. Editör atölye masası: solda araç kavanozu (fırça, silgi + kalınlık/opaklık), sağda sıradaki boşluk/geri al/yinele, boya izi ilerleme, seçili rengin tüpü (sürükle bırak burada), ahşap palet. Bitişte yaldızlı çerçeve ve "Eserin hazır." Yazı tipleri Fraunces (italik) ve DM Sans, pakete gömülü (çevrimdışı çalışır) |
| Ahşap palet ve sayfadaki palet | Sayfadaki palet (şartname) yerinde kaldı. Eskiden açılıp kapanan, sürüklenen mini palet artık sabit ahşap palet; üst şeritteki palet düğmesi onu gizler/gösterir (`paletteHidden` tercihi). Tasarımdaki filtre sekmeleri (yarım kalanlar/bitenler) listede olmadığı için eklenmedi; galeri bölümleri eskisi gibi "Fotoğraflarım" ve "Hazır sayfalar" |
| Tuval saydam | Masanın ahşap dokusu CSS'te; ana tuval `alpha: false` yerine saydam çiziliyor. Tablette çizim akıcılığı **denenmedi** |
| Galeriye kaydet (kullanıcı isteği, 2026-12-24) | "Görseli kaydet", "Videoyu kaydet" ve galeri menüsündeki "PNG olarak kaydet" dokunmatik cihazlarda paylaşım sayfasını açar (Web Share, dosya ile): iPad'de "Görüntüyü Kaydet", Android'de Galeri/Fotoğraflar seçilince dosya fotoğraf galerisine girer. Web'den doğrudan fotoğraf galerisine yazmanın başka yolu yok. Görsel hazırlanırken dokunma süresi dolarsa "Görsel hazır · Galeriye kaydet" penceresi tekrar dokunma ister. Fare kullanılan cihazlarda ve paylaşım olmayan tarayıcılarda eskisi gibi dosya indirilir |
| Geliştirme kancası | Yalnızca `npm run dev`'de `window.__editor` (tarayıcı testleri için); üretim derlemesinde yok |

## Test raporu

### Otomatik

- `tests/pipeline.test.ts` (vitest, 22 test), fotoğraf kipi dahil (sentetik gürültülü/gradyanlı girdi, büyütme + 7×7 çoğunluk süzgeci + bölge sınırı): paket bölüm 4 denetimlerinin aynısını geçiyor, deterministik, sınır aşılınca min. alan büyüyor, zorluk tablosu. Ayrıca tam boyutta iki komut satırı çalıştırmasında `page.json` ve `regions.bin` bayt bayt aynı; sembol ve kontrol noktaları kendi bölgesinde; min-area ve ince bölge kalmıyor; komşu bölgeler farklı renkte; yakın renk birleştirme; kayıt imzası; `index.json`'daki 8 sayfanın her biri geçerli ve 12/24/37 renkli sayfa var.
- `tests/engine.test.ts` (vitest, 19 test): bölge haritası çözümü ve page.json tutarlılığı (3 sayfa), doldurmada sızıntı yok (25 rastgele bölge, tüm pikseller denetlendi), 50 işlem geri al + yinele sonrası görüntü özeti aynı, yinele yığını temizlenmesi, bellek sınırı, ilerleme (%95 kuralı, tolerans 6, alfa 250, boş katmanda beyazlar tamam değil, %100 yalnızca hepsi tamamsa, silince düşme), palet düzeni, jest matematiği, yakınlaştırma sınırları.

### Masaüstü Chrome'da elle denendi (Windows, fare)

- Galeri, sayfa açma, tekerlekle yakınlaştırma (semboller yaklaşınca beliriyor), palet kutusundan renk seçme, fırçayla `j` bölgesinin kenarını çizme, 400 ms basılı tutarak doldurma, mini palet, Ctrl+Z / Ctrl+Shift+Z.
- Sekme yenilenince boyama, yüzde, seçili renk ve mini palet konumu yerinde.
- Kolay sayfanın tüm bölgeleri dolunca %100 tam son bölgede geldi; çizgiler/semboller/palet söndü, "Tekrar izle / Görseli kaydet / Galeri" çıktı; tekrar oynatma çalıştı, "Videoyu kaydet" düğmesi göründü.
- Yardımlı modda yanlış renkle doldurma reddedildi ve doğru kutu parladı; silgi tamamlanmayı geri aldı.
- Üretim derlemesi: service worker etkin; sunucu kapatılınca daha önce açılmış sayfa önbellekten açıldı.
- 1991 bölgeli stres sayfası açıldı (yayından kaldırıldı; yeniden üretmek için: `python tools/art/gen_stress.py` ve `npx tsx tools/make-page.ts ... --colors 30`); sığdırılmış görünümde kare ~3 ms, yakın görünümde ilk kare 318 ms (ilk GPU yüklemesi), sonrası ~6 ms (yalnızca CPU tarafı ölçüldü).

### Aşama 7: Fotoğrafını boya (2026-12-22, masaüstü Chrome + Node)

Test seti (Wikimedia Commons, serbest lisans; yalnızca yerelde, repoda değil): portre (Mae Carol Jemison, kamu malı), manzara (Zagedan Lakes, CC BY 4.0), evcil hayvan (Cat November 2010-1a, CC BY-SA 3.0), yemek (Vegetarian Pizza, CC BY-SA 4.0), gece (Galata Tower at night, CC BY-SA 4.0).

- **Ana konu boş sayfada tanınıyor:** 5/5 (orta ve zor, ayrıntı %50; görsellere bakılarak). Astronot (yüz, kask), dağ + göl, pizza tabağı, Galata Kulesi açık. **Kedi en zayıfı:** siluet ve kulaklar seçiliyor ama bulanık arka plandaki yumuşak geçişler halka halka kontura dönüşüyor; renkli hâlde net.
- **Bölge sayıları** (tam sayfa, ayrıntı %50): Kolay 150-297, Orta 373-698, Zor 886-1325. Hiçbiri üst sınırı aşmıyor; sade fotoğraf alt sınırın altında kalabiliyor (dosyaya göre normal).
- **Bölüm 4 otomatik testleri:** fotoğraf paketi aynı denetimleri geçiyor (yukarıda).
- **Ağ:** üretim derlemesinde önizleme ve tam sayfa boyunca ağ listesi boş; tek istek, sayfa editöre geçip adres değişince tarayıcının yeniden çektiği favicon (`icons/icon-192.png`). Not: DevTools ağ izlemesi açıkken worker'lar çok yavaşlıyor (hata ayıklayıcı her worker'a bağlanıyor); ölçümler izleme kapalıyken alındı.
- **Süre (masaüstü, makinede başka işler de çalışırken, dalgalı):** önizleme 0,8-4,3 sn (çoğu 1-2,5 sn), tam sayfa 3,4-10 sn (Node) / 7,3 sn (Chrome, gece/orta, editör açılışı dahil); ana iş parçacığında en uzun takılma 113 ms. **iPad'de ölçülmedi** (hedef: önizleme < 3 sn, tam sayfa < 20 sn).
- **İptal:** tam sayfa sürerken İptal → 12 sn sonra IndexedDB'de sayfa yok, ekran yerinde.
- Kırp (dikey/yatay/kare, sürükle, tekerlekle yakınlaştır, 90° döndür), zorluk, boyanmış/boş geçişi, palet + renk/bölge sayısı, renk ve ayrıntı kaydırıcıları: çalışıyor. Yeni ayar süren önizlemeyi iptal ediyor.
- Kayıt: yatay sayfa editörde doğru düzende açıldı; doldurulup sekme yenilenince %5 ve boyama yerinde; galeride "Fotoğraflarım" altında; yeniden adlandır ve sil (onaylı) çalışıyor, silince sayfa ve boyama kaydı birlikte gidiyor.
- Desteklenmeyen dosya → "Bu biçim desteklenmiyor, JPG veya PNG dene." Kısa kenarı < 600 px → uyarı, devam ediliyor. EXIF Orientation=6 ile yan saklanmış fotoğraf dik açıldı ve yönü "Dikey" seçildi.
- Aşama 8 fotoğraf sayfasında: 137 bölgeli yatay sayfanın tüm bölgeleri doldurulunca sondan bir önceki bölgede %99, son bölgede %100; bitiş ekranı ("Tekrar izle / Görseli kaydet / Galeri") çıktı, tekrar oynatma yatay sayfada çalıştı, "Görseli kaydet" 3394 × 2400 PNG üretti.
- Gerçek HEIC dosyası ve "depolama dolu" durumu **denenmedi** (kod yolu: `QuotaExceededError` → "Cihazda yer kalmadı, sayfa kaydedilmedi").

### Tablette denendi (2026-12-22)

Kullanıcı yayındaki sürümü (GitHub Pages) bir **Android tablette** denedi ve her şeyin çalıştığını bildirdi. Model, kalem kullanılıp kullanılmadığı ve aşağıdaki maddelerin hangilerine tek tek bakıldığı belirtilmedi; bu yüzden maddeler ayrı ayrı işaretlenmedi.

### Bölüm 12 maddeleri (tek tek doğrulanmadı)

- [x] Android tablet + kalem: kalem algılanıyor, sonra tek parmak kaydırıyor; avuç içi leke bırakmıyor (kullanıcı denedi)
- [ ] Android tablet + kalem: **basınç çizgi kalınlığını değiştirmiyor** (kullanıcı bildirdi) — nedeni araştırılıyor, geçici `kalem-testi.html` ile ham değerler okunacak
- [ ] iPad Safari + kalem: avuç içi, basınç — **denenmedi**
- [x] Android tablet — kullanıcı denedi, çalışıyor. Android telefon **denenmedi** (masaüstü Chrome'da açılıyor: geçti)
- [ ] Gerçek dokunmatik jestler (iki parmak kaydır/yakınlaştır/döndür, iki/üç parmak dokunuş, hızlı kıstırma, 80 ms iptal) — **denenmedi**, yalnızca birim testindeki jest matematiği doğrulandı
- [ ] Çizimde 60 fps hissi — cihazda **denenmedi**
- [ ] Ekran döndürme — **denenmedi** (pencere boyutu değişimi kod yolu aynı)
- [ ] 20 dakika boyamada bellek — **denenmedi** (geri alma 150 MB ile sınırlı)
- [ ] Uçak modu — gerçek cihazda **denenmedi**; sunucuyu kapatarak masaüstünde geçti
- [ ] Video dışa aktarma dosyasının oynatılması ve PNG indirme — indirme tetiklenmedi. PNG içeriği yakalanarak doğrulandı: dikey sayfada 2400 × 3394, yatay fotoğraf sayfasında 3394 × 2400 (Aşama 8)
- [x] Yan çekilmiş telefon fotoğrafı doğru yönde açılıyor — masaüstü Chrome'da EXIF Orientation=6 ile denendi; gerçek telefon fotoğrafıyla **denenmedi**
- [x] Fotoğraftan üretilen sayfa uygulama kapatılıp açılınca duruyor — masaüstü Chrome'da sekme yenilenerek denendi
- [x] Hazır sayfaların hiçbiri referans videodaki çizimin kopyası değil

## Bilinen eksikler / riskler

- `DecompressionStream` gerekiyor (Safari 16.4+, Chrome 80+). Daha eski tarayıcılarda sayfa açılmaz.
- Fotoğraf işleme `OffscreenCanvas` ve `CompressionStream` ister (Safari 16.4+).
- Tam sayfa fotoğraf işleme 8 milyon piksellik ara diziler kullanır (~200 MB tepe); eski iPad'lerde bellek yetmeyebilir, denenmeli.
- iOS'ta büyük canvas bellek sınırı: 2400 × 3394 boya + geçici çizgi tuvali (~65 MB). Eski iPad'lerde denenmeli.
