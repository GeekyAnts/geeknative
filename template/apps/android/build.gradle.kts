plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.android.library) apply false
    alias(libs.plugins.kotlin.compose) apply false
    alias(libs.plugins.kotlin.serialization) apply false
    alias(libs.plugins.hotreload) apply false
    id("com.google.gms.google-services") version "4.6.0" apply false
}

// Enabled during `geeknative run android --hot` (including Gradle Tooling API
// recompiles inside that session, which read `.hotreload/enabled`).
if (
    providers.gradleProperty("hotReload").isPresent ||
    providers.fileContents(layout.projectDirectory.file(".hotreload/enabled")).asText.isPresent
) {
    apply(plugin = "dev.thuat.hotreload")
}
