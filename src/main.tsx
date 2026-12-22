import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Challenges } from './Challenges'
import './styles.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Challenges />
  </StrictMode>,
)
