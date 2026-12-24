import { useFormContext } from '@evershop/evershop/components/common/form/Form';
import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { AdsText, AgreeText, Tick } from '../../../ui/legal.js';

/** Both boxes start empty. Only the first is needed to open an account; the server checks it too. */
export default function Terms({ version }) {
  const {
    register,
    formState: { errors }
  } = useFormContext();
  if (!version) return null; // nothing to agree to yet
  return (
    <div className="pt-1">
      <Tick
        id="vnTerms"
        error={errors.vnTerms?.message}
        {...register('vnTerms', { required: _('Please agree to the terms of sale first.') })}
      >
        <AgreeText />
      </Tick>
      <Tick id="vnMarketing" {...register('vnMarketing')}>
        <AdsText />
      </Tick>
    </div>
  );
}
export const layout = { areaId: 'customerRegisterForm', sortOrder: 35 };
export const query = `query Query { version: vnTermsVersion }`;
