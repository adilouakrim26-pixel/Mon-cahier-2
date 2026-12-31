# تشغيل توليد التمارين (QCU) بالليل أوتوماتيكياً واخا التيليفون طافي 🌙

هاد المجلد واجد باش ترفعو ف **GitHub** ويخدم بوحدو كل **30 دقيقة** ما بين **22:00 و 06:00** بتوقيت المغرب (`Africa/Casablanca`) بلا ما تخلي التيليفون ولا البيسي شاعلين.

كل مرة كيدور كيعمر **20 سؤال QCU** نقيين للدرس لي فيه أقل عدد ديال الأسئلة، وكيربطهم بنفس قاعدة البيانات:
`ai-studio-android-conceptv-47902a8a-f5f1-4661-a132-f61b07b673d8`

## الخطوات من التيليفون (سهلة بزاف):

### 1. دير Repository جديد ف GitHub
- دخل ل [github.com](https://github.com) ودير **New repository** (سمّيه مثلاً `mon-cahier-nightly-qcu`).
- خليه **Private** باش يكون محمي.

### 2. رفع هاد الملفات الأربعة ل Repository
- `package.json`
- `generate-nightly.mjs`
- `.github/workflows/nightly-qcu.yml`
- `README.md`

### 3. زيد Secrets (ممنوع تحط المفاتيح ف الكود!)
ف GitHub دخل ل:
**Settings → Secrets and variables → Actions → New repository secret**

وزيد جوج ديال Secrets:
1. **`GEMINI_API_KEY`**  
   حط فيها مفتاح Gemini API ديالك (من Google AI Studio).
2. **`FIREBASE_SERVICE_ACCOUNT_JSON`**  
   حط فيها المحتوى كامل ديال ملف Service Account JSON من Firebase:
   - Firebase Console → Project Settings (`gen-lang-client-0908229091`)
   - Service accounts → **Generate new private key**
   - فتح الملف لي تيليشارجا، دير Copy للـ JSON كامل، وحطّو ف هاد Secret.

### 4. جرّبها دابا باش تتأكد
- دخل ل تبويب **Actions** ف GitHub.
- اختار **Nightly QCU Generator (22h00–06h00 Africa/Casablanca)**.
- ضغط **Run workflow** (خلّي `force_run = true` فالتجربة اللولى).
- من بعد غتبقى خدامة بوحدها كل ليلة مع 22:00، وإلا سالات الكوطا (HTTP 429) كتحبس بنظافة وكتعاود الليلة لي من بعد.

### ملاحظة مهمة
التطبيق ف الويب و الأندرويد غايجبدو الأسئلة الجداد أوتوماتيكياً حيت السكريبت كيحدّث `app_config/sync.questionsVersion` كل مرة كيزيد شي أسئلة.
