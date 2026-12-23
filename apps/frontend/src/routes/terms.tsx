import { createFileRoute } from '@tanstack/react-router'
import { TermsPage } from './legal/terms-page'

export const Route = createFileRoute('/terms')({
  component: TermsPage,
})
