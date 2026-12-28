# Cristina Recipes: كيفاش تخدم بالسيت

## 1. طلع السيت (مرة وحدة)

1. حل حساب فـ github.com و صاوب repository جديد.
2. دخل ليه، ورك على **Add file > Upload files**، و جر كلشي اللي داخل هاد الدوسي. من بعد **Commit changes**.
3. حل حساب فـ netlify.com بحساب GitHub، و زيد سيت جديد من الـ repository ديالك. الإعدادات موجودة فـ `netlify.toml`.
4. غيعطيك رابط ديال السيت. الدومين ديالك تقدر تربطو من بعد من إعدادات Netlify.

## 2. ربط Google Analytics

1. دخل لـ analytics.google.com، صاوب property، و زيد **Web data stream** بالرابط ديال السيت.
2. كوبي **Measurement ID**. كيبدا بـ `G-`.
3. حل `site.json` فـ GitHub (القلم ديال التعديل) و حطو هنا:

       "googleAnalyticsId": "G-XXXXXXXXXX",

4. Commit. ملي يتجدد السيت، دخل ليه (و ورك **Accept** إلا سولك)، و شوف Realtime فـ Google Analytics.

الزوار من أمريكا كيتحسبو نيشان. اللي من أوروبا كيتحسبو غير إلا وركو Accept.

## 3. زيد وصفة ولا مقال

1. فـ GitHub، دخل لدوسي `recipes` (ولا `articles`).
2. **Add file > Create new file**، و سميه بالإنجليزية بلا فراغات، بحال `lemon-cake.md`.
3. كوبي المحتوى ديال `_template.md`، لصقو، و بدل النص.
4. Commit. السيت كيتجدد بوحدو.

فالوصفات، خلي العناوين `## Ingredients` و `## Method` كيف ما هوما.

**التصويرة:** طلعها لدوسي `images`، و كتب سميتها فالوصفة: `image: lemon-cake.jpg`

## 4. بدل السمية ولا الجملة ديال الصفحة الأولى

كلشي فـ `site.json`. الألوان الفوق فـ `assets/style.css`. كتب على راسك فـ `pages/about.md`.

## إلا السيت ما تجددش

شوف الـ deploy log فـ Netlify: كاين سطر كيبدا بـ `ERROR:` كيقول ليك أي فيشي فيه المشكل.

باش تشوف السيت فالبيسي قبل ما تطلعو، حل `dist/index.html`.
