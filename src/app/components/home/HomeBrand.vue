<script setup lang="ts">
withDefaults(defineProps<{
  variant?: 'hero' | 'compact'
  headingId?: string
}>(), {
  variant: 'compact',
  headingId: 'home-heading',
})
</script>

<template>
  <div class="home-brand" :class="`variant-${variant}`" lang="en">
    <div class="home-brand-title">
      <h1 :id="headingId">Uber Tax</h1>
      <span class="home-brand-illustration">
        <img class="home-brand-courier" src="../../../assets/brand-courier.png" width="129" height="80" alt="">
      </span>
    </div>
    <p>Food Delivery Tax Ledger &amp; Accounting Export Suite</p>
  </div>
</template>

<style scoped>
.home-brand {
  view-transition-name: home-brand;
  display: grid;
  gap: .25rem;
}
.home-brand-title {
  display: flex;
  align-items: flex-end;
  gap: .7rem;
}
.home-brand h1 {
  margin: 0;
  font-size: clamp(2.1rem, 4vw, 2.8rem);
  font-weight: 800;
  line-height: 1.05;
  color: var(--ink);
  letter-spacing: -.025em;
}
.home-brand p {
  margin: 0;
  color: var(--muted);
  font-size: var(--text-md);
}
.home-brand-illustration {
  display: inline-flex;
  align-items: flex-end;
  gap: .25rem;
}
.home-brand-illustration img {
  display: block;
  height: 3.5rem;
  width: auto;
}
.home-brand.variant-hero {
  justify-items: center;
}
.home-brand.variant-hero .home-brand-title {
  justify-content: center;
}
.home-brand.variant-hero h1 {
  font-size: clamp(2.5rem, 5.5vw, 3.35rem);
}
.home-brand.variant-hero .home-brand-illustration img {
  height: 4.4rem;
}
</style>
