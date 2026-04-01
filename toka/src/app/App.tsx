import { RouterProvider } from "react-router";
import { router } from "./routes";
import { CRMProvider } from "./context/CRMContext";
import { ThemeProvider } from "./context/ThemeContext";
import { FocusModeProvider } from "./context/FocusModeContext";
import { AuthProvider } from "./context/AuthContext";
import { ErrorBoundary } from "./components/ErrorBoundary";

export default function App() {
  return (
    <ErrorBoundary variant="page">
      <AuthProvider>
        <ThemeProvider>
          <FocusModeProvider>
            <CRMProvider>
              <RouterProvider router={router} />
            </CRMProvider>
          </FocusModeProvider>
        </ThemeProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}