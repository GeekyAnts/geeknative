pluginManagement {
    repositories {
        google {
            content {
                includeGroupByRegex("com\\.android.*")
                includeGroupByRegex("com\\.google.*")
                includeGroupByRegex("androidx.*")
            }
        }
        mavenCentral()
        gradlePluginPortal()
    }
    // The published plugin marker is a POM with no jar. The implementation module is what Gradle can download.
    resolutionStrategy {
        eachPlugin {
            if (requested.id.id == "dev.thuat.hotreload") {
                useModule("dev.thuat:gradle-plugin:${requested.version}")
            }
        }
    }
}

plugins {
    // Lets Gradle download the JDK the build needs (see gradle/gradle-daemon-jvm.properties).
    id("org.gradle.toolchains.foojay-resolver-convention") version "1.0.0"
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "App"
include(":app")
// geeknative-packages:begin
// geeknative-packages:end
