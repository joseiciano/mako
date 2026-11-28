import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Route } from '../_authenticated.billing'
import { validateBillingSearch } from './billing-search'

const mocks = vi.hoisted(function createMocks() {
  return { BillingSmart: vi.fn() }
})

vi.mock('./billing-smart', function mockBillingSmart() {
  return { BillingSmart: mocks.BillingSmart }
})

describe('billing route', function billingRouteSuite() {
  const navigate = vi.fn()

  beforeEach(function resetMocks() {
    navigate.mockReset()
    mocks.BillingSmart.mockReset().mockImplementation(function MockSmart(props) {
      return <button onClick={props.onReturnHandled}>handled {props.returnSessionId}</button>
    })
    vi.spyOn(Route, 'useNavigate').mockReturnValue(navigate)
  })

  it('validates the search with the billing search validator', function run() {
    expect(Route.options.validateSearch).toBe(validateBillingSearch)
  })

  it('passes the session_id search param to BillingSmart', function run() {
    vi.spyOn(Route, 'useSearch').mockReturnValue({ session_id: 'cs_test_1' })
    const Component = Route.options.component as () => React.ReactNode
    render(<Component />)
    expect(screen.getByRole('button')).toHaveTextContent('handled cs_test_1')
  })

  it('removes the query parameter with a history replace once handled', function run() {
    vi.spyOn(Route, 'useSearch').mockReturnValue({ session_id: 'cs_test_1' })
    const Component = Route.options.component as () => React.ReactNode
    render(<Component />)
    screen.getByRole('button').click()
    expect(navigate).toHaveBeenCalledWith({ search: {}, replace: true })
  })
})
