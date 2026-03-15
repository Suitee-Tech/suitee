import { RouterProvider } from "react-router";
import { router } from "./routes";
import { CRMProvider } from "./context/CRMContext";
import { ThemeProvider } from "./context/ThemeContext";
import { AuthProvider } from "./context/AuthContext";

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <CRMProvider>
          <RouterProvider router={router} />
        </CRMProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}