import React from 'react';
import { SocialButtons } from '../../../ui/social.js';

export default function SocialLogin({ providers, terms }) {
  return <SocialButtons terms={terms} providers={providers} />;
}
export const layout = { areaId: 'customerRegisterFormAfter', sortOrder: 10 };
export const query = `query Query { providers: vnSocialLogins terms: vnTermsVersion }`;
