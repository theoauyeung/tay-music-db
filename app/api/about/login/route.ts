import { denyOtherSites, logIn, logOut } from '@/app/owner'

export async function POST(req: Request) {
  const no = denyOtherSites(req)
  if (no) return no
  const body = await req.json().catch(() => null)
  return logIn(req, body?.password)
}

export async function DELETE(req: Request) {
  return denyOtherSites(req) ?? logOut(req)
}
