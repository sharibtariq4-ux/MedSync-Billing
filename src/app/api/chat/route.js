import { NextResponse } from "next/server";

// Mock chat messages database
let mockChatMessages = [
  {
    id: "msg_001",
    userId: "patient_1",
    userRole: "patient",
    message: "I have a severe headache, what should I do?",
    response:
      "For a severe headache, try the following: 1) Rest in a dark, quiet room 2) Apply a cold/warm compress to your head or neck 3) Stay hydrated 4) Take over-the-counter pain relievers if appropriate. If the headache is accompanied by other symptoms like vision changes, confusion, or fever, seek immediate medical attention or call 911.",
    timestamp: "2025-05-13T10:30:00Z",
    status: "resolved",
  },
  {
    id: "msg_002",
    userId: "patient_1",
    userRole: "patient",
    message: "What is the appointment schedule for Dr. Sarah Smith?",
    response:
      "Dr. Sarah Smith is available on Mondays through Fridays from 9:00 AM to 5:00 PM. The available time slots are: 9:00 AM, 10:00 AM, 11:00 AM, 2:00 PM, 3:00 PM, and 4:00 PM. Please contact the reception desk at (555) 123-4567 or book online at your convenience.",
    timestamp: "2025-05-12T14:15:00Z",
    status: "resolved",
  },
];

// Get chat history
export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const userId = searchParams.get("userId");
    const userRole = searchParams.get("userRole");
    const limit = parseInt(searchParams.get("limit") || "50");

    let filtered = [...mockChatMessages];

    if (userId) {
      filtered = filtered.filter((msg) => msg.userId === userId);
    }
    if (userRole) {
      filtered = filtered.filter((msg) => msg.userRole === userRole);
    }

    // Sort by timestamp descending and limit
    filtered = filtered
      .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
      .slice(0, limit);

    return NextResponse.json({
      success: true,
      data: filtered,
    });
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to fetch chat history" },
      { status: 500 },
    );
  }
}

// Send chat message and get response
export async function POST(request) {
  try {
    const { userId, userRole, message } = await request.json();

    if (!userId || !userRole || !message) {
      return NextResponse.json(
        { error: "userId, userRole, and message are required" },
        { status: 400 },
      );
    }

    // Generate AI-like response based on message content
    let response = generateChatbotResponse(message, userRole);

    const newMessage = {
      id: `msg_${Date.now()}`,
      userId,
      userRole,
      message,
      response,
      timestamp: new Date().toISOString(),
      status: "resolved",
    };

    mockChatMessages.push(newMessage);

    return NextResponse.json({
      success: true,
      data: newMessage,
    });
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to send message" },
      { status: 500 },
    );
  }
}

// Chatbot response generator
function generateChatbotResponse(message, userRole) {
  const lowerMessage = message.toLowerCase();

  // Healthcare-related responses
  if (
    lowerMessage.includes("symptom") ||
    lowerMessage.includes("pain") ||
    lowerMessage.includes("fever")
  ) {
    return "I understand you're experiencing health concerns. Please describe your symptoms in more detail. For emergencies with chest pain, difficulty breathing, or severe symptoms, please call 911 immediately. Our medical professionals are here to help - would you like to book an appointment with a doctor?";
  }

  if (
    lowerMessage.includes("appointment") ||
    lowerMessage.includes("schedule")
  ) {
    return "You can book an appointment through our patient portal or contact our reception desk at (555) 123-4567. Please provide your preferred date, time, and doctor specialization. Our doctors are available Monday through Friday from 9:00 AM to 5:00 PM.";
  }

  if (
    lowerMessage.includes("insurance") ||
    lowerMessage.includes("copay") ||
    lowerMessage.includes("deductible")
  ) {
    return "For insurance-related inquiries, please check your policy details or contact your insurance provider directly. Our billing team can also assist with understanding your coverage. Please contact our billing department at (555) 456-7890.";
  }

  if (
    lowerMessage.includes("medication") ||
    lowerMessage.includes("prescription")
  ) {
    return "Please consult with your doctor regarding medications. Do not adjust your medication without professional medical advice. If you need a prescription refill, please contact your doctor's office or your pharmacy.";
  }

  if (
    lowerMessage.includes("first aid") ||
    lowerMessage.includes("emergency")
  ) {
    return "In case of medical emergencies, please call 911 immediately. For non-emergency first aid: Severe bleeding - apply pressure with clean cloth. Choking - perform Heimlich maneuver. Burns - cool with water. Always seek professional medical help for serious injuries.";
  }

  if (lowerMessage.includes("doctor") || lowerMessage.includes("specialist")) {
    return "Our clinic offers various specializations including General Medicine and Cardiology. Would you like information about a specific doctor or specialty? Our doctors have extensive qualifications and are in-network with most major insurance plans.";
  }

  if (
    lowerMessage.includes("invoice") ||
    lowerMessage.includes("billing") ||
    lowerMessage.includes("payment")
  ) {
    return "You can view and download your invoices from your patient portal dashboard. If you have questions about specific charges or need help with payment arrangements, please contact our billing team at (555) 456-7890.";
  }

  if (userRole === "doctor" || userRole === "admin") {
    if (lowerMessage.includes("patient") || lowerMessage.includes("schedule")) {
      return "You can view your patient schedule and appointment details in your professional dashboard. For operational support, please contact your clinic administrator or use the help center.";
    }

    if (lowerMessage.includes("finance") || lowerMessage.includes("billing")) {
      return "Billing and financial management tools are available in your admin dashboard. For specific financial queries or to adjust billing settings, please contact your clinic's financial management team.";
    }
  }

  // Default response
  return "Thank you for your question. I'm here to help with healthcare-related inquiries. Please provide more details about your concern, and I'll do my best to assist. For urgent medical matters, please contact our medical professionals or call 911.";
}
