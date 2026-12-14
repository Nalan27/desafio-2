// Login via Amazon Cognito (somente convite — não há tela de cadastro).
// Usa aws-amplify Auth; o access token sai para a API do buyer.

import { Amplify } from 'aws-amplify';
import {
  fetchAuthSession,
  signIn as amplifySignIn,
  signOut as amplifySignOut,
} from 'aws-amplify/auth';

import { config } from './config';

Amplify.configure({
  Auth: {
    Cognito: {
      userPoolId: config.userPoolId,
      userPoolClientId: config.userPoolClientId,
    },
  },
});

export async function entrar(email: string, senha: string): Promise<void> {
  // signIn falha com UserAlreadyAuthenticatedException se sobrou sessão.
  await amplifySignOut();
  const res = await amplifySignIn({ username: email, password: senha });
  if (res.nextStep.signInStep !== 'DONE') {
    throw new Error(`login incompleto: ${res.nextStep.signInStep}`);
  }
}

export async function sair(): Promise<void> {
  await amplifySignOut();
}

export async function accessToken(): Promise<string | null> {
  try {
    const sessao = await fetchAuthSession();
    return sessao.tokens?.accessToken.toString() ?? null;
  } catch {
    return null;
  }
}
