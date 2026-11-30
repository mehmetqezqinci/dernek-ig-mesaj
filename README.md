# Dernek Instagram Mesaj Sistemi
Supabase: dc-aile-destek-merkezi (şema uygulandı, `schema.sql` sadece kayıt amaçlı).
1. GitHub'a yükle, Vercel'e bağla; `.env.example`'daki değişkenleri Vercel > Environment Variables'a gir.
2. Meta Developers: Instagram webhook URL = `https://SITE.vercel.app/api/webhook`, verify token = `IG_VERIFY_TOKEN`, `messages` alanına abone ol.
3. WhatsApp Cloud API'de 3 değişkenli ({{1}} gönderen, {{2}} kategori/öncelik, {{3}} mesaj) Türkçe şablon onaylat; adı `WA_TEMPLATE`.
4. Panele giriş: Supabase Auth'taki admin/staff rolü olan kullanıcı.
