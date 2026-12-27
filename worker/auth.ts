import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { username } from 'better-auth/plugins';
import { drizzle } from 'drizzle-orm/d1';
import * as schema from './schema';
import { emailVerificationEnabled, sendVerification, type EmailEnv } from './email';
import type { SubmissionEnv } from './submission-types';
export interface Env extends EmailEnv, SubmissionEnv {
  SHOP_CACHE?: KVNamespace;
  DB: D1Database;
  PHOTOS: R2Bucket;
  ASSETS: Fetcher;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
  DATASET_STAGE?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}
export function authOptions(env: Env) {
  return {
    database: drizzleAdapter(drizzle(env.DB, { schema }), { provider: 'sqlite', schema }),
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    advanced: { ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] } },
    trustedOrigins: [env.BETTER_AUTH_URL],
    emailAndPassword: { enabled: true, minPasswordLength: 8, maxPasswordLength: 128 },
    // Existing password accounts must prove ownership before linking Google.
    // Keep local email verification and provider verification checks enabled.
    account: {
      accountLinking: { enabled: true, allowDifferentEmails: false, updateUserInfoOnLink: false },
    },
    ...(emailVerificationEnabled(env)
      ? {
          emailVerification: {
            sendOnSignUp: false,
            sendOnSignIn: false,
            autoSignInAfterVerification: false,
            expiresIn: 3600,
            sendVerificationEmail: async (
              { user, url }: { user: { email: string }; url: string },
              request?: Request,
            ) => sendVerification(env, user, url, request),
          },
        }
      : {}),
    plugins: [
      username({
        immutableUsername: false,
        minUsernameLength: 3,
        maxUsernameLength: 30,
        usernameValidator: (value) => /^[a-zA-Z0-9_]+$/.test(value),
      }),
    ],
    databaseHooks: {
      user: {
        create: {
          before: async (data) => ({
            data: {
              ...data,
              username:
                (data as typeof data & { username?: string }).username ||
                `ramen_${crypto.randomUUID().replaceAll('-', '').slice(0, 20)}`,
            },
          }),
        },
      },
    },
    rateLimit: {
      enabled: true,
      storage: 'database',
      window: 60,
      max: 100,
      customRules: { '/send-verification-email': { window: 60, max: 3 } },
    },
    socialProviders:
      env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
        ? { google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } }
        : {},
  } satisfies BetterAuthOptions;
}
export function createAuth(env: Env) {
  return betterAuth(authOptions(env));
}
