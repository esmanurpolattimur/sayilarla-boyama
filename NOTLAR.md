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
| Damlalık | Boya katmanındaki rengi beyaz üzerine bindirip en yakın palet rengini seçer |
| Geri alma sınırı | Bellek 150 MB'ı aşınca en eski adım silinir (en az 1 adım kalır). 50 adım ayrı sınır değil: tam sayfa doldurmalarda 50 adım iPad belleğini aşabilir |
| Yinele verisi | "Sonraki hâl" karoları ilk geri almada yakalanır; bellek sayımına dahil |
| CPU kopyası | Boya katmanının RGBA kopyası (`Surface`) tutulur; ilerleme, geri alma, damlalık buradan okur, GPU'dan her seferinde geri okuma yok |
| Sonraki boşluk | Seçili renkte kalan bölgelerden ekran merkezine en yakını; bölge ekranın ~%45'ini kaplayacak ölçek (en fazla 4x) |
| Bitişte tekrar | Tamamlanmış sayfa yeniden açılınca bitiş görünümü (çizgisiz) gösterilir; bir şey silinirse çizgiler geri gelir |
| Tekrar süresi | `clamp(işlem × 120 ms, 5 s, 10 s)` |
| Video biçimi | Sırayla: mp4 (avc1), mp4, webm vp9, webm vp8, webm |
| Küçük resim | Kayıtta 360 px; boyama + %60 çizgi (bitmişse çizgisiz) |
| Bozuk kayıt | Kullanıcıya diyalogla söylenir, sayfa boş açılır, ilk kayıtta eski kayıt üzerine yazılır |
| Service worker | `sw.js` derlemede sürüm ve dosya listesi gömülerek üretilir (`sw/sw.template.js`). Kabuk kurulumda, sayfa paketleri açıldıkça önbelleğe girer. Önbellek eşleşmesinde `ignoreVary` kullanılır (aksi hâlde `Vary: Origin` yüzünden çevrimdışı JS gelmiyordu) |
| Dokunma hedefleri | Tüm düğmeler ≥ 44 × 44 px |
| Mini palet ve sonraki boşluk düğmeleri | Üst çubukta (konumları dosyada belirtilmemişti) |
| Geliştirme kancası | Yalnızca `npm run dev`'de `window.__editor` (tarayıcı testleri için); üretim derlemesinde yok |

## Test raporu

### Otomatik

- `tests/pipeline.test.ts` (vitest, 17 test): tam boyutta iki komut satırı çalıştırmasında `page.json` ve `regions.bin` bayt bayt aynı; sembol ve kontrol noktaları kendi bölgesinde; min-area ve ince bölge kalmıyor; komşu bölgeler farklı renkte; yakın renk birleştirme; kayıt imzası; `index.json`'daki 8 sayfanın her biri geçerli ve 12/24/37 renkli sayfa var.
- `tests/engine.test.ts` (vitest, 19 test): bölge haritası çözümü ve page.json tutarlılığı (3 sayfa), doldurmada sızıntı yok (25 rastgele bölge, tüm pikseller denetlendi), 50 işlem geri al + yinele sonrası görüntü özeti aynı, yinele yığını temizlenmesi, bellek sınırı, ilerleme (%95 kuralı, tolerans 6, alfa 250, boş katmanda beyazlar tamam değil, %100 yalnızca hepsi tamamsa, silince düşme), palet düzeni, jest matematiği, yakınlaştırma sınırları.

### Masaüstü Chrome'da elle denendi (Windows, fare)

- Galeri, sayfa açma, tekerlekle yakınlaştırma (semboller yaklaşınca beliriyor), palet kutusundan renk seçme, fırçayla `j` bölgesinin kenarını çizme, 400 ms basılı tutarak doldurma, mini palet, Ctrl+Z / Ctrl+Shift+Z.
- Sekme yenilenince boyama, yüzde, seçili renk ve mini palet konumu yerinde.
- Kolay sayfanın tüm bölgeleri dolunca %100 tam son bölgede geldi; çizgiler/semboller/palet söndü, "Tekrar izle / Görseli kaydet / Galeri" çıktı; tekrar oynatma çalıştı, "Videoyu kaydet" düğmesi göründü.
- Yardımlı modda yanlış renkle doldurma reddedildi ve doğru kutu parladı; silgi tamamlanmayı geri aldı.
- Üretim derlemesi: service worker etkin; sunucu kapatılınca daha önce açılmış sayfa önbellekten açıldı.
- 1991 bölgeli stres sayfası açıldı (yayından kaldırıldı; yeniden üretmek için: `python tools/art/gen_stress.py` ve `npx tsx tools/make-page.ts ... --colors 30`); sığdırılmış görünümde kare ~3 ms, yakın görünümde ilk kare 318 ms (ilk GPU yüklemesi), sonrası ~6 ms (yalnızca CPU tarafı ölçüldü).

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
- [ ] Video dışa aktarma dosyasının oynatılması ve PNG indirme — indirme tetiklenmedi; PNG kaynağı 2400 × 3394 doğrulandı
- [x] Sayfaların hiçbiri referans videodaki çizimin kopyası değil

## Bilinen eksikler / riskler

- `DecompressionStream` gerekiyor (Safari 16.4+, Chrome 80+). Daha eski tarayıcılarda sayfa açılmaz.
- iOS'ta büyük canvas bellek sınırı: 2400 × 3394 boya + geçici çizgi tuvali (~65 MB). Eski iPad'lerde denenmeli.
