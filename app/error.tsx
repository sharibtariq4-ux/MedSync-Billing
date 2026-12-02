"use client";

import ErrorMessage from "./components/ErrorMessage";

export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorMessage error={error} retry={retry} home="/" />;
}
