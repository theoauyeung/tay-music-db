import type { NextConfig } from 'next'
import { IMAGE_REMOTE_PATTERNS } from './data/artwork/hosts'

// Marks the build, so statistics saved by an earlier one are not reused (analytics/site/saved.ts).
// Kept in the environment because Next reads this file once per build worker.
process.env.BUILD_STAMP ??= String(Date.now())

const nextConfig: NextConfig = {
  env: { BUILD_STAMP: process.env.BUILD_STAMP },
  typescript: { ignoreBuildErrors: true },
  images: {
    remotePatterns: IMAGE_REMOTE_PATTERNS,
  },
}

export default nextConfig
