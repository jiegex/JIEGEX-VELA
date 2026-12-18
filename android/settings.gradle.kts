pluginManagement {
    repositories {
        // Prefer Google and Aliyun mirrors; retain canonical repositories as fallbacks.
        google()
        maven(url = "https://maven.aliyun.com/repository/google")
        maven(url = "https://maven.aliyun.com/repository/gradle-plugin")
        maven(url = "https://maven.aliyun.com/repository/central")
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        maven(url = "https://maven.aliyun.com/repository/google")
        maven(url = "https://maven.aliyun.com/repository/central")
        mavenCentral()
        maven(url = "https://jitpack.io")
    }
}
rootProject.name = "VELA-TV"
include(":app")
