plugins {
    id("com.android.library")
}

android {
    namespace = "dev.geeknative.location"
    compileSdk = 37

    defaultConfig {
        minSdk = 24
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

group = "dev.geeknative"
version = "0.1.0"
