import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// 註冊 Service Worker:stale-while-revalidate 快取 /rules /users /schedule
// 第二次進頁時 API 可從 cache 立即 return(0ms),同時背景 refresh 給下次用
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // SW 註冊失敗不影響功能,靜默忽略
    });
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
