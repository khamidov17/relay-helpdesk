import { perHour, perMinute, type Lockout } from './rate-limit'

const int = (name: string, fallback: number) => {
  const n = Number(process.env[name])
  return Number.isFinite(n) && n > 0 ? n : fallback
}
/** All limits can be tuned through the environment. */
export const policy = {
  widgetReadIp: () => perMinute(int('RATE_WIDGET_READ_IP_PER_MIN', 120), 60),
  widgetWriteIp: () => perMinute(int('RATE_WIDGET_WRITE_IP_PER_MIN', 30), 20),
  widgetKey: () => perMinute(int('RATE_WIDGET_KEY_PER_MIN', 600), 200),
  newSessionsPerKey: () => perHour(int('RATE_WIDGET_SESSIONS_PER_KEY_PER_HOUR', 30)),
  loginIp: () => perMinute(int('RATE_LOGIN_IP_PER_MIN', 20), 10),
  loginEmail: (): Lockout => ({
    max: int('RATE_LOGIN_MAX_FAILURES', 5),
    windowSec: 15 * 60,
    lockSec: int('RATE_LOGIN_LOCK_SECONDS', 15 * 60),
  }),
  signupIp: () => perHour(int('RATE_SIGNUP_IP_PER_HOUR', 10), 5),
  inviteUser: () => perHour(int('RATE_INVITE_PER_HOUR', 30), 10),
  mailSender: () => perMinute(int('RATE_MAIL_SENDER_PER_MIN', 10), 10),
  mailOrg: () => perMinute(int('RATE_MAIL_ORG_PER_MIN', 120), 60),
}
