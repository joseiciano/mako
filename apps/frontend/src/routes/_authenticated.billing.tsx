import { createFileRoute } from '@tanstack/react-router'
import { validateBillingSearch } from './billing/billing-search'
import { BillingSmart } from './billing/billing-smart'

export const Route = createFileRoute('/_authenticated/billing')({
  validateSearch: validateBillingSearch,
  component: BillingRoute,
})

function BillingRoute() {
  const { session_id: sessionId } = Route.useSearch()
  const navigate = Route.useNavigate()

  return (
    <BillingSmart
      returnSessionId={sessionId}
      onReturnHandled={function clearSessionId() {
        void navigate({ search: {}, replace: true })
      }}
    />
  )
}
