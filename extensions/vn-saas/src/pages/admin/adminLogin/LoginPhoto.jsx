import React from 'react';

/** Beside the sign-in form. Decoration only, so screen readers skip it. */
export default function LoginPhoto() {
  return (
    <img className="login-photo" src="/api/login-photo-1.webp" width="1036" height="1154" alt="" fetchPriority="high" />
  );
}

export const layout = { areaId: 'content', sortOrder: 20 };
