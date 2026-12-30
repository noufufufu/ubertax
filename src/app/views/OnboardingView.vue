<script setup lang="ts">
import { useRouter } from 'vue-router'
import HomeOnboarding from '../components/home/HomeOnboarding.vue'

const router = useRouter()

function onYearCreated(year: number): void {
  void router.push({ name: 'import', params: { year } })
}
</script>

<template>
  <section class="home home-onboarding" aria-labelledby="first-year-heading">
    <HomeOnboarding @created="onYearCreated" />
  </section>
</template>

<style scoped>
.home {
  display: grid;
  justify-items: center;
  align-content: start;
  overflow: auto;
  padding-inline: .75rem;
}
</style>
