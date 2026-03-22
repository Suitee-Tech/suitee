import { RouterProvider } from "react-router";
import { router } from "./routes";
import { CRMProvider } from "./context/CRMContext";
import { ThemeProvider } from "./context/ThemeContext";
import { AuthProvider } from "./context/AuthContext";
import { ErrorBoundary } from "./components/ErrorBoundary";

export default function App() {
  return (
    <ErrorBoundary variant="page">
      <ThemeProvider>
        <AuthProvider>
          <CRMProvider>
            <RouterProvider router={router} />
          </CRMProvider>
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}