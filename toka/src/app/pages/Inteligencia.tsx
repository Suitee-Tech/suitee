import { useNavigate } from "react-router";
import { AIChat } from "../components/ai/AIChat";

export default function Inteligencia() {
  const navigate = useNavigate();
  return <AIChat isOpen={true} mode="page" onClose={() => navigate(-1)} />;
}

