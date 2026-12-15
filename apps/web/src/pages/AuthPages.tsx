import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { type Resolver, useForm } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { type LoginInput, type RegisterInput, loginSchema, registerSchema } from '@spectrace/shared';
import { useLogin, useRegister } from '../api/hooks';
import { safeNext } from '../auth/RequireAuth';
import { ErrorSummary, SubmitButton, TextField } from '../ui/forms';
import { AuthLayout } from '../ui/AuthLayout';
import { applyServerErrors } from '../ui/serverErrors';

export function LoginPage() {
  const login = useLogin();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [summary, setSummary] = useState<string[]>([]);
  const { register, handleSubmit, setError, formState: { errors } } = useForm<LoginInput>({ resolver: zodResolver(loginSchema) as Resolver<LoginInput> });

  const onSubmit = handleSubmit(async (values) => {
    setSummary([]);
    try {
      await login.mutateAsync(values);
      navigate(safeNext(params.get('next')), { replace: true });
    } catch (err) {
      setSummary(applyServerErrors(err, setError, ['email', 'password']));
    }
  });

  return (
    <AuthLayout>
      <h1>Sign in</h1>
      <form onSubmit={onSubmit} noValidate>
        <ErrorSummary messages={summary} />
        <TextField id="email" label="Email" type="email" autoComplete="email" error={errors.email?.message} {...register('email')} />
        <TextField id="password" label="Password" type="password" autoComplete="current-password" error={errors.password?.message} {...register('password')} />
        <SubmitButton pending={login.isPending}>Sign in</SubmitButton>
      </form>
      <p>
        No account? <Link to="/register">Create one</Link>
      </p>
    </AuthLayout>
  );
}

export function RegisterPage() {
  const signUp = useRegister();
  const navigate = useNavigate();
  const [summary, setSummary] = useState<string[]>([]);
  const { register, handleSubmit, setError, formState: { errors } } = useForm<RegisterInput>({ resolver: zodResolver(registerSchema) as Resolver<RegisterInput> });

  const onSubmit = handleSubmit(async (values) => {
    setSummary([]);
    try {
      await signUp.mutateAsync(values);
      navigate('/projects', { replace: true });
    } catch (err) {
      setSummary(applyServerErrors(err, setError, ['email', 'password', 'displayName']));
    }
  });

  return (
    <AuthLayout>
      <h1>Create account</h1>
      <form onSubmit={onSubmit} noValidate>
        <ErrorSummary messages={summary} />
        <TextField id="displayName" label="Display name" autoComplete="name" error={errors.displayName?.message} {...register('displayName')} />
        <TextField id="email" label="Email" type="email" autoComplete="email" error={errors.email?.message} {...register('email')} />
        <TextField
          id="password"
          label="Password"
          type="password"
          autoComplete="new-password"
          hint="At least 8 characters with upper and lower case, a digit and a symbol."
          error={errors.password?.message}
          {...register('password')}
        />
        <SubmitButton pending={signUp.isPending}>Create account</SubmitButton>
      </form>
      <p>
        Already registered? <Link to="/login">Sign in</Link>
      </p>
    </AuthLayout>
  );
}
