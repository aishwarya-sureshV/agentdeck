package expo.modules.agentdecklink

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class AgentDeckLinkModule : Module() {
  companion object { init { System.loadLibrary("agentdeck_mobile_link") } }
  private external fun nativeCall(input: String): String
  override fun definition() = ModuleDefinition {
    Name("AgentDeckLink")
    AsyncFunction("execute") { input: String -> nativeCall(input) }
  }
}
