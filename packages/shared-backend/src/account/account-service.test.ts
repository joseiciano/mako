import { describe, expect, it, vi } from 'vitest'
import type { SqlQuery } from '../index'
import type { PremiumCancellationService } from '../premium'
import {
  AccountRepository,
  createInMemoryAccountDataSource,
  type SqlQueryExecutor,
} from './account-repository'
import { AccountService } from './account-service'
import {
  AccountNotFoundError,
  AccountSubscriptionCancelError,
  AccountUnauthorizedError,
  AccountValidationError,
  type AccountSession,
  type AccountSubscriptionCanceller,
} from './types'

const activeSession: AccountSession = {
  userId: '11111111-1111-4111-8111-111111111111',
  email: 'candidate@mako.dev',
}

function createProfileService() {
  const accountRepository = new AccountRepository(
    createInMemoryAccountDataSource([
      {
        id: activeSession.userId,
        email: activeSession.email,
        displayName: 'Candidate One',
        credits: 10,
        freeStandardInterviews: 1,
        freeAiInterviews: 1,
        isVerifiedInterviewer: false,
        createdAt: '2026-01-02T00:00:00.000Z',
      },
    ]),
  )

  return new AccountService(accountRepository)
}

describe('AccountService', function suite() {
  it('getAccount returns active account profile', async function run() {
    const service = createProfileService()

    const profile = await service.getAccount(activeSession)

    expect(profile.id).toBe(activeSession.userId)
    expect(profile.email).toBe(activeSession.email)
    expect(profile.displayName).toBe('Candidate One')
  })

  it('getAccount requires authenticated session', async function run() {
    const service = createProfileService()

    await expect(service.getAccount(null)).rejects.toBeInstanceOf(
      AccountUnauthorizedError,
    )
  })

  it('updateProfile persists display name updates', async function run() {
    const service = createProfileService()

    const updatedProfile = await service.updateProfile(activeSession, {
      displayName: '  Updated Name  ',
    })

    expect(updatedProfile.displayName).toBe('Updated Name')

    const refreshedProfile = await service.getAccount(activeSession)
    expect(refreshedProfile.displayName).toBe('Updated Name')
  })

  it('updateProfile validates display name input', async function run() {
    const service = createProfileService()

    await expect(
      service.updateProfile(activeSession, {
        displayName: '   ',
      }),
    ).rejects.toBeInstanceOf(AccountValidationError)
  })

  it('updateProfile throws not found when account is missing', async function run() {
    const service = new AccountService(
      new AccountRepository(createInMemoryAccountDataSource([])),
    )

    await expect(
      service.updateProfile(activeSession, {
        displayName: 'Any Name',
      }),
    ).rejects.toBeInstanceOf(AccountNotFoundError)
  })

  it('deleteAccount rejects unauthenticated requests', async function run() {
    const service = new AccountService(
      new AccountRepository({
        dataSource: createInMemoryAccountDataSource([]),
        queryExecutor: createDeleteQueryExecutor({ didDelete: true }),
      }),
    )

    await expect(service.deleteAccount(null)).rejects.toBeInstanceOf(
      AccountUnauthorizedError,
    )
  })

  it('deleteAccount runs cleanup workflow and returns success', async function run() {
    const cleanupWorkflow = vi.fn(async function cleanupWorkflow() {})
    const service = new AccountService(
      new AccountRepository({
        dataSource: createInMemoryAccountDataSource([]),
        queryExecutor: createDeleteQueryExecutor({ didDelete: true }),
      }),
      cleanupWorkflow,
    )

    const result = await service.deleteAccount(activeSession)

    expect(result).toEqual({ success: true })
    expect(cleanupWorkflow).toHaveBeenCalledWith(activeSession.userId)
  })

  it('deleteAccount throws not found when user is missing', async function run() {
    const service = new AccountService(
      new AccountRepository({
        dataSource: createInMemoryAccountDataSource([]),
        queryExecutor: createDeleteQueryExecutor({ didDelete: false }),
      }),
    )

    await expect(service.deleteAccount(activeSession)).rejects.toBeInstanceOf(
      AccountNotFoundError,
    )
  })

  it('deleteAccount cancels upcoming interviews through the premium service before soft delete', async function run() {
    const cancelUpcomingInterviewsForUser = vi.fn(async function cancel() {
      return { outcome: 'cancelled', count: 0 }
    })
    const premiumCancellationService = {
      cancelUpcomingInterviewsForUser,
    } as unknown as PremiumCancellationService
    const persistOutboxEvent = vi.fn(async function persist() {})

    const accountRepository = new AccountRepository({
      dataSource: createInMemoryAccountDataSource([]),
      queryExecutor: createDeleteQueryExecutor({ didDelete: true }),
    })
    const deleteAccountSpy = vi.spyOn(accountRepository, 'deleteAccount')

    const service = new AccountService(
      accountRepository,
      async function noopCleanupWorkflow() {},
      undefined,
      premiumCancellationService,
      persistOutboxEvent,
    )

    const result = await service.deleteAccount(activeSession)

    expect(result).toEqual({ success: true })
    expect(cancelUpcomingInterviewsForUser).toHaveBeenCalledWith({
      userId: activeSession.userId,
      persistOutboxEvent: expect.any(Function),
      softDeleteAccount: expect.any(Function),
    })
    expect(deleteAccountSpy).not.toHaveBeenCalled()
  })

  it('deleteAccount passes the transaction query executor through to persistOutboxEvent', async function run() {
    let capturedPersistOutboxEvent:
      | ((event: unknown, queryExecutor: unknown) => Promise<void>)
      | undefined
    const cancelUpcomingInterviewsForUser = vi.fn(async function cancel(input: {
      userId: string
      persistOutboxEvent: (event: unknown, queryExecutor: unknown) => Promise<void>
      softDeleteAccount?: (queryExecutor: SqlQueryExecutor) => Promise<void>
    }) {
      capturedPersistOutboxEvent = input.persistOutboxEvent
      if (input.softDeleteAccount) {
        await input.softDeleteAccount(createDeleteQueryExecutor({ didDelete: true }))
      }
      return { outcome: 'cancelled', count: 0 }
    })
    const premiumCancellationService = {
      cancelUpcomingInterviewsForUser,
    } as unknown as PremiumCancellationService
    const persistOutboxEvent = vi.fn(async function persist() {})

    const accountRepository = new AccountRepository({
      dataSource: createInMemoryAccountDataSource([]),
      queryExecutor: createDeleteQueryExecutor({ didDelete: true }),
    })
    const deleteAccountSpy = vi.spyOn(accountRepository, 'deleteAccount')

    const service = new AccountService(
      accountRepository,
      async function noopCleanupWorkflow() {},
      undefined,
      premiumCancellationService,
      persistOutboxEvent,
    )

    await service.deleteAccount(activeSession)

    expect(capturedPersistOutboxEvent).toBeDefined()
    // softDeleteAccount (invoked by the mock cancel() above) already persisted
    // the Story 5.15 privacy-cleanup outbox event once.
    expect(persistOutboxEvent).toHaveBeenCalledTimes(1)
    expect((persistOutboxEvent.mock.calls as unknown[][])[0]![0]).toMatchObject({
      event_type: 'account.privacy_cleanup_requested',
      user_id: activeSession.userId,
    })

    const txExecutor = createDeleteQueryExecutor({ didDelete: true })
    await capturedPersistOutboxEvent!(
      { event_type: 'interview.cancelled' },
      txExecutor,
    )
    expect(persistOutboxEvent).toHaveBeenCalledTimes(2)
    expect((persistOutboxEvent.mock.calls as unknown[][])[1]![0]).toMatchObject({
      event_type: 'interview.cancelled',
    })
    expect((persistOutboxEvent.mock.calls as unknown[][])[1]![1]).toBe(txExecutor)
  })

  it('deleteAccount does not soft delete the account when premium cancellation fails', async function run() {
    const cancellationError = new Error('Upcoming interview cancellation failed.')
    const cancelUpcomingInterviewsForUser = vi.fn(async function cancel() {
      throw cancellationError
    })
    const premiumCancellationService = {
      cancelUpcomingInterviewsForUser,
    } as unknown as PremiumCancellationService

    const accountRepository = new AccountRepository({
      dataSource: createInMemoryAccountDataSource([]),
      queryExecutor: createDeleteQueryExecutor({ didDelete: true }),
    })
    const deleteAccountSpy = vi.spyOn(accountRepository, 'deleteAccount')

    const service = new AccountService(
      accountRepository,
      async function noopCleanupWorkflow() {},
      undefined,
      premiumCancellationService,
      async function persist() {},
    )

    await expect(service.deleteAccount(activeSession)).rejects.toBe(
      cancellationError,
    )
    expect(deleteAccountSpy).not.toHaveBeenCalled()
  })

  it('deleteAccount propagates AccountNotFoundError when softDeleteAccount reports missing account', async function run() {
    const cancelUpcomingInterviewsForUser = vi.fn(async function cancel(input: {
      userId: string
      persistOutboxEvent: () => Promise<void>
      softDeleteAccount?: (queryExecutor: SqlQueryExecutor) => Promise<void>
    }) {
      if (input.softDeleteAccount) {
        throw new AccountNotFoundError('Unable to delete account because it does not exist or is already deleted.')
      }
      return { outcome: 'cancelled', count: 0 }
    })
    const premiumCancellationService = {
      cancelUpcomingInterviewsForUser,
    } as unknown as PremiumCancellationService

    const accountRepository = new AccountRepository({
      dataSource: createInMemoryAccountDataSource([]),
      queryExecutor: createDeleteQueryExecutor({ didDelete: true }),
    })
    const deleteAccountSpy = vi.spyOn(accountRepository, 'deleteAccount')

    const service = new AccountService(
      accountRepository,
      async function noopCleanupWorkflow() {},
      undefined,
      premiumCancellationService,
      async function persist() {},
    )

    await expect(service.deleteAccount(activeSession)).rejects.toBeInstanceOf(
      AccountNotFoundError,
    )
    expect(deleteAccountSpy).not.toHaveBeenCalled()
  })

  it('deleteAccount softDeleteAccount passes query executor to repository deleteAccount', async function run() {
    const passedExecutors: SqlQueryExecutor[] = []
    const cancelUpcomingInterviewsForUser = vi.fn(async function cancel(input: {
      userId: string
      persistOutboxEvent: () => Promise<void>
      softDeleteAccount?: (queryExecutor: SqlQueryExecutor) => Promise<void>
    }) {
      if (input.softDeleteAccount) {
        const mockExecutor = createDeleteQueryExecutor({ didDelete: true })
        passedExecutors.push(mockExecutor)
        await input.softDeleteAccount(mockExecutor)
      }
      return { outcome: 'cancelled', count: 0 }
    })
    const premiumCancellationService = {
      cancelUpcomingInterviewsForUser,
    } as unknown as PremiumCancellationService

    const accountRepository = new AccountRepository({
      dataSource: createInMemoryAccountDataSource([]),
      queryExecutor: createDeleteQueryExecutor({ didDelete: true }),
    })
    const deleteAccountSpy = vi.spyOn(accountRepository, 'deleteAccount')

    const service = new AccountService(
      accountRepository,
      async function noopCleanupWorkflow() {},
      undefined,
      premiumCancellationService,
      async function persist() {},
    )

    const result = await service.deleteAccount(activeSession)

    expect(result).toEqual({ success: true })
    expect(deleteAccountSpy).toHaveBeenCalledTimes(1)
    expect(deleteAccountSpy).toHaveBeenCalledWith(
      activeSession.userId,
      passedExecutors[0],
    )
  })

  it('deleteAccount persists a privacy-cleanup outbox event atomically with the soft delete', async function run() {
    const cancelUpcomingInterviewsForUser = vi.fn(async function cancel(input: {
      userId: string
      persistOutboxEvent: (event: unknown, queryExecutor: SqlQueryExecutor) => Promise<void>
      softDeleteAccount?: (queryExecutor: SqlQueryExecutor) => Promise<void>
    }) {
      const mockExecutor = createDeleteQueryExecutor({ didDelete: true })
      if (input.softDeleteAccount) {
        await input.softDeleteAccount(mockExecutor)
      }
      return { outcome: 'cancelled', count: 0 }
    })
    const premiumCancellationService = {
      cancelUpcomingInterviewsForUser,
    } as unknown as PremiumCancellationService

    const accountRepository = new AccountRepository({
      dataSource: createInMemoryAccountDataSource([]),
      queryExecutor: createDeleteQueryExecutor({ didDelete: true }),
    })

    const persistOutboxEvent = vi.fn(async function persist() {})

    const service = new AccountService(
      accountRepository,
      async function noopCleanupWorkflow() {},
      undefined,
      premiumCancellationService,
      persistOutboxEvent,
    )

    const result = await service.deleteAccount(activeSession)

    expect(result).toEqual({ success: true })
    expect(persistOutboxEvent).toHaveBeenCalledTimes(1)
    const [event, queryExecutor] = (persistOutboxEvent.mock.calls as unknown[][])[0]!
    expect(event).toMatchObject({
      event_type: 'account.privacy_cleanup_requested',
      user_id: activeSession.userId,
      idempotency_key: `account.privacy_cleanup_requested:${activeSession.userId}`,
    })
    expect(queryExecutor).toBeDefined()
  })

  it('deleteAccount passes persistOutboxEvent that receives the transaction queryExecutor', async function run() {
    const receivedArgs: { event: unknown; queryExecutor: unknown }[] = []
    const cancelUpcomingInterviewsForUser = vi.fn(async function cancel(input: {
      userId: string
      persistOutboxEvent: (event: unknown, queryExecutor: SqlQueryExecutor) => Promise<void>
      softDeleteAccount?: (queryExecutor: SqlQueryExecutor) => Promise<void>
    }) {
      const mockExecutor = createDeleteQueryExecutor({ didDelete: true })
      await input.persistOutboxEvent({ event_type: 'interview.cancelled' }, mockExecutor)
      if (input.softDeleteAccount) {
        await input.softDeleteAccount(mockExecutor)
      }
      return { outcome: 'cancelled', count: 1 }
    })
    const premiumCancellationService = {
      cancelUpcomingInterviewsForUser,
    } as unknown as PremiumCancellationService

    const accountRepository = new AccountRepository({
      dataSource: createInMemoryAccountDataSource([]),
      queryExecutor: createDeleteQueryExecutor({ didDelete: true }),
    })

    const persistOutboxEvent = vi.fn(async function persist(event: unknown, queryExecutor: SqlQueryExecutor) {
      receivedArgs.push({ event, queryExecutor })
    })

    const service = new AccountService(
      accountRepository,
      async function noopCleanupWorkflow() {},
      undefined,
      premiumCancellationService,
      persistOutboxEvent,
    )

    const result = await service.deleteAccount(activeSession)

    expect(result).toEqual({ success: true })
    // One call from the mock cancel() simulating an interview.cancelled
    // outbox event, and one from softDeleteAccount persisting the Story
    // 5.15 privacy-cleanup outbox event.
    expect(persistOutboxEvent).toHaveBeenCalledTimes(2)
    expect(receivedArgs).toHaveLength(2)
    expect(receivedArgs[0]!.event).toEqual({ event_type: 'interview.cancelled' })
    expect(receivedArgs[0]!.queryExecutor).toBeDefined()
    expect(receivedArgs[1]!.event).toMatchObject({
      event_type: 'account.privacy_cleanup_requested',
      user_id: activeSession.userId,
    })
    expect(receivedArgs[1]!.queryExecutor).toBeDefined()
  })
})

function createDeleteQueryExecutor(options: { didDelete: boolean }): SqlQueryExecutor {
  return {
    async query<Row>(queryInput: SqlQuery) {
      if (queryInput.text.includes('UPDATE "user"')) {
        return {
          rows: options.didDelete ? ([{ id: activeSession.userId }] as Row[]) : [],
        }
      }

      return {
        rows: [] as Row[],
      }
    },
  }
}

describe('AccountService subscription cancellation', function subscriptionSuite() {
  const noopCleanup = async function noopCleanupWorkflow() {}

  function createCanceller(
    liveIds: string[],
    cancelSubscription: AccountSubscriptionCanceller['cancelSubscription'] = async function ok() {},
  ) {
    return {
      listLiveSubscriptionIds: vi.fn(async function list() {
        return liveIds
      }),
      cancelSubscription: vi.fn(cancelSubscription),
    }
  }

  function createLogger() {
    return { info: vi.fn(), error: vi.fn() }
  }

  it('cancels every live subscription before the demo-mode soft delete', async function run() {
    const order: string[] = []
    const canceller = createCanceller(['sub_1', 'sub_2'], async function cancel(id) {
      order.push(`cancel:${id}`)
    })
    const accountRepository = new AccountRepository({
      dataSource: createInMemoryAccountDataSource([]),
      queryExecutor: createDeleteQueryExecutor({ didDelete: true }),
    })
    vi.spyOn(accountRepository, 'deleteAccount').mockImplementation(async function del() {
      order.push('soft-delete')
      return true
    })
    const logger = createLogger()
    const service = new AccountService(
      accountRepository, noopCleanup, logger, undefined, undefined, canceller,
    )

    await expect(service.deleteAccount(activeSession)).resolves.toEqual({ success: true })

    expect(canceller.listLiveSubscriptionIds).toHaveBeenCalledWith(activeSession.userId)
    expect(order).toEqual(['cancel:sub_1', 'cancel:sub_2', 'soft-delete'])
    expect(logger.info).toHaveBeenCalledWith('account_delete.subscription_cancelled', {
      userId: activeSession.userId,
      subscriptionId: 'sub_1',
    })
    expect(logger.info).toHaveBeenCalledWith('account_delete.subscription_cancelled', {
      userId: activeSession.userId,
      subscriptionId: 'sub_2',
    })
  })

  it('cancels subscriptions before the premium cancellation transaction starts', async function run() {
    const order: string[] = []
    const canceller = createCanceller(['sub_1'], async function cancel() {
      order.push('cancel')
    })
    const premiumCancellationService = {
      cancelUpcomingInterviewsForUser: vi.fn(async function transaction() {
        order.push('transaction')
        return { outcome: 'cancelled', count: 0 }
      }),
    } as unknown as PremiumCancellationService
    const service = new AccountService(
      new AccountRepository({
        dataSource: createInMemoryAccountDataSource([]),
        queryExecutor: createDeleteQueryExecutor({ didDelete: true }),
      }),
      noopCleanup,
      undefined,
      premiumCancellationService,
      async function persist() {},
      canceller,
    )

    await service.deleteAccount(activeSession)

    expect(order).toEqual(['cancel', 'transaction'])
  })

  it('deletes as before when the user has no live subscriptions', async function run() {
    const canceller = createCanceller([])
    const service = new AccountService(
      new AccountRepository({
        dataSource: createInMemoryAccountDataSource([]),
        queryExecutor: createDeleteQueryExecutor({ didDelete: true }),
      }),
      noopCleanup, undefined, undefined, undefined, canceller,
    )

    await expect(service.deleteAccount(activeSession)).resolves.toEqual({ success: true })
    expect(canceller.cancelSubscription).not.toHaveBeenCalled()
  })

  it('blocks deletion with AccountSubscriptionCancelError and soft-deletes nothing when Stripe fails', async function run() {
    const canceller = createCanceller(['sub_1'], async function fail() {
      throw new Error('stripe down')
    })
    const accountRepository = new AccountRepository({
      dataSource: createInMemoryAccountDataSource([]),
      queryExecutor: createDeleteQueryExecutor({ didDelete: true }),
    })
    const deleteSpy = vi.spyOn(accountRepository, 'deleteAccount')
    const invalidateSpy = vi.spyOn(accountRepository, 'invalidateSessions')
    const cleanup = vi.fn(noopCleanup)
    const premiumCancellationService = {
      cancelUpcomingInterviewsForUser: vi.fn(),
    } as unknown as PremiumCancellationService
    const logger = createLogger()
    const service = new AccountService(
      accountRepository, cleanup, logger, premiumCancellationService, async function persist() {}, canceller,
    )

    await expect(service.deleteAccount(activeSession)).rejects.toBeInstanceOf(
      AccountSubscriptionCancelError,
    )

    expect(premiumCancellationService.cancelUpcomingInterviewsForUser).not.toHaveBeenCalled()
    expect(deleteSpy).not.toHaveBeenCalled()
    expect(invalidateSpy).not.toHaveBeenCalled()
    expect(cleanup).not.toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalledWith('account_delete.subscription_cancel_failed', {
      userId: activeSession.userId,
      subscriptionId: 'sub_1',
    })
  })

  it('stops at the first failure and a retry succeeds once Stripe recovers', async function run() {
    let healthy = false
    const canceller = createCanceller(['sub_1', 'sub_2'], async function cancel(id) {
      if (id === 'sub_2' && !healthy) throw new Error('stripe down')
    })
    const service = new AccountService(
      new AccountRepository({
        dataSource: createInMemoryAccountDataSource([]),
        queryExecutor: createDeleteQueryExecutor({ didDelete: true }),
      }),
      noopCleanup, undefined, undefined, undefined, canceller,
    )

    await expect(service.deleteAccount(activeSession)).rejects.toBeInstanceOf(
      AccountSubscriptionCancelError,
    )
    healthy = true
    await expect(service.deleteAccount(activeSession)).resolves.toEqual({ success: true })
  })

  it('also blocks when listing live subscriptions fails', async function run() {
    const canceller = {
      listLiveSubscriptionIds: vi.fn(async function list(): Promise<string[]> {
        throw new Error('db down')
      }),
      cancelSubscription: vi.fn(),
    }
    const service = new AccountService(
      new AccountRepository({
        dataSource: createInMemoryAccountDataSource([]),
        queryExecutor: createDeleteQueryExecutor({ didDelete: true }),
      }),
      noopCleanup, undefined, undefined, undefined, canceller,
    )

    await expect(service.deleteAccount(activeSession)).rejects.toBeInstanceOf(
      AccountSubscriptionCancelError,
    )
  })
})
