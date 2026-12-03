const prod = process.env.NODE_ENV === 'production'

// Next.js injects inline bootstrap scripts, so script-src needs 'unsafe-inline' until a
// nonce-based policy is added. Everything else is locked to this origin.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${prod ? '' : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  // 'self' covers the same-origin /live WebSocket; dev adds the HMR socket.
  `connect-src 'self'${prod ? '' : ' ws: wss:'}`,
  "object-src 'none'",
  "base-uri 'self'",
  // Stripe Checkout / Portal are reached by redirect from a billing form.
  "form-action 'self' https://checkout.stripe.com https://billing.stripe.com",
  // The chat widget is a script that renders into the host page, not an iframe, so the
  // app itself never needs to be framed.
  "frame-ancestors 'none'",
].join('; ')

const security = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  },
  ...(prod
    ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }]
    : []),
]

export default {
  poweredByHeader: false,
  serverExternalPackages: [
    'postgres',
    'bullmq',
    'ioredis',
    'nodemailer',
    'mailparser',
    'smtp-server',
    'mailauth',
  ],
  async headers() {
    return [
      { source: '/:path*', headers: security },
      {
        // The embeddable widget must load from any customer website.
        source: '/widget.js',
        headers: [
          { key: 'Access-Control-Allow-Origin', value: '*' },
          { key: 'Cross-Origin-Resource-Policy', value: 'cross-origin' },
          { key: 'Cache-Control', value: 'public, max-age=300' },
        ],
      },
    ]
  },
}
