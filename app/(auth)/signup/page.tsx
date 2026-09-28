import { redirect } from 'next/navigation'
import { SignUpForm } from '@/components/auth/signup-form'
import { isPublicSignupAllowed } from '@/lib/env'
import { loginPath } from '@/lib/auth/paths'

export default function SignUpPage() {
  if (!isPublicSignupAllowed()) {
    redirect(`${loginPath()}?error=signup_disabled`)
  }

  return <SignUpForm />
}
