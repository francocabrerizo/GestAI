"use server";

import { redirect } from "next/navigation";
import {
  createBrokerAuthAccount,
  deleteBrokerAuthAccount,
  signInWithEmailPassword,
  signOutCurrentUser,
} from "@/shared/auth/provider";
import { deriveDefaultCurrency, sanitizeNextPath } from "./domain";
import { onboardBrokerTenant } from "./repository";
import {
  loginSchema,
  registerBrokerSchema,
  type AuthFormState,
} from "./schema";

export async function loginAction(
  _prevState: AuthFormState,
  formData: FormData
): Promise<AuthFormState> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    next: formData.get("next") ? String(formData.get("next")) : undefined,
  });

  if (!parsed.success) {
    return {
      fieldErrors: parsed.error.flatten().fieldErrors,
      error: "Revisa los datos ingresados para continuar.",
    };
  }

  const result = await signInWithEmailPassword(
    parsed.data.email,
    parsed.data.password
  );

  if (!result.ok) {
    return {
      error: result.error ?? "No pudimos iniciar sesión.",
    };
  }

  redirect(sanitizeNextPath(parsed.data.next));
}

export async function registerBrokerAction(
  _prevState: AuthFormState,
  formData: FormData
): Promise<AuthFormState> {
  const parsed = registerBrokerSchema.safeParse({
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    password: formData.get("password"),
    organizationName: formData.get("organizationName"),
    region: formData.get("region"),
  });

  if (!parsed.success) {
    return {
      fieldErrors: parsed.error.flatten().fieldErrors,
      error: "Completa correctamente todos los campos del registro.",
    };
  }

  const { fullName, email, password, organizationName, region } = parsed.data;

  // 1. Crear identidad en proveedor de Auth (desacoplado en src/shared/auth/)
  const createdAuth = await createBrokerAuthAccount({
    email,
    password,
    fullName,
  });

  if (!createdAuth.ok || !createdAuth.data) {
    return {
      error: createdAuth.error ?? "No pudimos crear tu cuenta de acceso.",
    };
  }

  // 2. Provisionar public.users + organization + owner role + permissions + membership + audit_log
  try {
    await onboardBrokerTenant({
      userId: createdAuth.data.id,
      email: createdAuth.data.email,
      fullName,
      organizationName,
      region,
      currency: deriveDefaultCurrency(region),
    });
  } catch (error) {
    await deleteBrokerAuthAccount(createdAuth.data.id).catch(() => {});
    const message =
      error instanceof Error
        ? error.message
        : "Ocurrió un error al crear tu inmobiliaria.";
    return { error: message };
  }

  // 3. Establecer sesión activa inmediatamente tras el onboarding
  const signedIn = await signInWithEmailPassword(email, password);
  if (!signedIn.ok) {
    redirect("/login?registered=1");
  }

  redirect("/");
}

export async function logoutAction(): Promise<void> {
  await signOutCurrentUser();
  redirect("/login");
}
