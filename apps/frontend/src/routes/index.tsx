import { createFileRoute } from '@tanstack/react-router'
import { LandingSmart } from './landing/landing-smart'

export const Route = createFileRoute('/')({
  component: LandingSmart,
})
