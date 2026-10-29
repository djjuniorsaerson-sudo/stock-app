import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Status } from '../components/Status'
describe('Status',()=>{it('muestra una alerta de stock bajo',()=>{render(<Status value="Stock bajo"/>);expect(screen.getByText('Stock bajo')).toHaveClass('text-amber-800')})})

