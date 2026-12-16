import { createRoot } from 'react-dom/client'
import { App } from './App'
import './design.css'
import './app.css'
function start() {
  createRoot(document.getElementById('root')!).render(<App />)
}
// 单文件被内联时，宿主注入的 Bridge 脚本可能排在应用之后。
if (document.readyState === 'loading')
  document.addEventListener('DOMContentLoaded', start, { once: true })
else start()
