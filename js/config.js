// 로그인·서버 알람 설정 (Supabase). 비워 두면 로그인 없이 이 브라우저에만 저장하는 방식으로 동작합니다.
// 여기 넣는 값은 공개돼도 괜찮은 값입니다 (각자 자기 데이터만 보도록 데이터베이스에서 막혀 있음).
// 봇 토큰, ALERT_KEY, service_role 키는 절대 여기에 넣지 마세요.
window.OKX_CONFIG = {
  supabaseUrl: 'https://yumzhqaqiilfjpaikchv.supabase.co',      // 예: 'https://abcd1234.supabase.co'  (Project Settings → Data API 또는 API Keys 화면)
  supabaseKey: 'sb_publishable_D5MU_VItI7FAQavw-C4OUg_v3lcC4VW',      // Publishable key (sb_publishable_...) 또는 anon public key
  telegramBot: 'okxcall_w_bot',      // 텔레그램 봇 아이디, @ 없이. 예: 'myokx_alert_bot'
};
