import type { SqlQueryExecutor } from '../index'

export type StripeCustomerUser = {
  id: string
  email: string
  name: string
  stripeCustomerId: string | null
}

type StripeCustomerUserRow = {
  id: string
  email: string
  name: string
  stripe_customer_id: string | null
}

export class StripeCustomerRepository {
  constructor(private readonly executor: SqlQueryExecutor) {}

  async getUser(userId: string): Promise<StripeCustomerUser | null> {
    const result = await this.executor.query<StripeCustomerUserRow>({
      text: `
        SELECT id, email, name, stripe_customer_id
        FROM "user"
        WHERE id = $1
          AND deleted_at IS NULL
        LIMIT 1;
      `,
      values: [userId],
    })

    const [row] = result.rows
    if (!row) {
      return null
    }

    return { id: row.id, email: row.email, name: row.name, stripeCustomerId: row.stripe_customer_id }
  }

  /** The live (not soft-deleted) user linked to a Stripe customer, or null. */
  async findUserIdByStripeCustomerId(stripeCustomerId: string): Promise<string | null> {
    const result = await this.executor.query<{ id: string }>({
      text: `
        SELECT id
        FROM "user"
        WHERE stripe_customer_id = $1
          AND deleted_at IS NULL
        LIMIT 1;
      `,
      values: [stripeCustomerId],
    })

    return result.rows[0]?.id ?? null
  }

  /** Stores the id only while the column is still null; false means another writer stored one first. */
  async setIfUnset(userId: string, stripeCustomerId: string): Promise<boolean> {
    const result = await this.executor.query<{ stripe_customer_id: string }>({
      text: `
        UPDATE "user"
        SET stripe_customer_id = $2
        WHERE id = $1
          AND stripe_customer_id IS NULL
          AND deleted_at IS NULL
        RETURNING stripe_customer_id;
      `,
      values: [userId, stripeCustomerId],
    })

    return result.rows.length > 0
  }
}
