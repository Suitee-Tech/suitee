import { useRouteError, isRouteErrorResponse } from 'react-router';
import { ErrorFallback } from './ui/ErrorFallback';

export function RouteErrorFallback() {
  const error = useRouteError();

  let errorObj: Error;
  if (isRouteErrorResponse(error)) {
    errorObj = new Error(`${error.status} — ${error.statusText || error.data}`);
  } else if (error instanceof Error) {
    errorObj = error;
  } else {
    errorObj = new Error(String(error));
  }

  const handleReset = () => {
    window.location.reload();
  };

  return (
    <ErrorFallback
      error={errorObj}
      resetError={handleReset}
      variant="page"
    />
  );
}
