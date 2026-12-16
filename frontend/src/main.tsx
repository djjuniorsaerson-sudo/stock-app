import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { AuthProvider } from './context/AuthContext'
import { ThemeProvider } from './context/ThemeContext'
import { AppErrorBoundary } from './components/AppErrorBoundary'
import '@fontsource/poppins/latin-400.css'
import '@fontsource/poppins/latin-500.css'
import '@fontsource/poppins/latin-600.css'
import '@fontsource/poppins/latin-700.css'
import './index.css'
createRoot(document.getElementById('root')!).render(<StrictMode><AppErrorBoundary><ThemeProvider><BrowserRouter><AuthProvider><App/></AuthProvider></BrowserRouter></ThemeProvider></AppErrorBoundary></StrictMode>)

