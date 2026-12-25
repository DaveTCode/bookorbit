<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import ToggleSwitch from '@/components/ui/ToggleSwitch.vue'
import { useDisplaySettings } from '@/composables/useDisplaySettings'
const { t } = useI18n()
const { tableZebraStriping } = useDisplaySettings()
</script>
<template>
  <div class="space-y-6">
    <div>
      <p class="settings-group-label">
        {{ t('settings.appearance.layout.listTableViews.title') }}
      </p>
      <div class="settings-card">
        <div class="flex items-center justify-between gap-3 px-4 py-3 md:px-5 md:py-3.5 bg-card">
          <div class="min-w-0">
            <p class="settings-label">
              {{ t('settings.appearance.layout.zebraStriping.label') }}
            </p>
            <p class="settings-hint overflow-hidden text-ellipsis whitespace-nowrap md:whitespace-normal md:overflow-visible">
              {{ t('settings.appearance.layout.zebraStriping.hint') }}
            </p>
          </div>
          <ToggleSwitch v-model="tableZebraStriping" />
        </div>
      </div>
    </div>
  </div>
</template>
